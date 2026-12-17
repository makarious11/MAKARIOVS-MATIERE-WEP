import crypto from 'crypto';
import { NextResponse } from 'next/server';
import { withSentinel } from '@/lib/sentinel';
import {
  getServerCatalog,
  getServerCoupons,
  getServerOrders,
  incrementServerCouponUsage,
  saveServerOrder,
  saveServerPatron,
  updateServerOrderStatus,
  deleteServerOrder,
} from '@/lib/serverDb';
import { EGYPT_GOVERNORATES } from '@/lib/governorates';
import { getStoreSettings } from '@/lib/storeSettings';
import { dispatchMetaCapiPurchase } from '@/lib/metaCapi';
import { markAbandonedCheckoutRecovered } from '@/lib/abandonedCheckouts';
import { MaisonOrder } from '@/lib/orders';
import {
  ORDER_RECEIPT_COOKIE_NAME,
  buildSecureCookieOptions,
  checkRateLimit,
  createOrderReceiptToken,
  getClientIp,
  isIpBlocked,
  isValidEgyptianPhone,
  isValidEmail,
  logSecurityEvent,
  parseCookieHeader,
  requireAdmin,
  sanitizeText,
} from '@/lib/security';
import {
  appendFinancialAudit,
  checkIdempotencyKey,
  checkReplayViolation,
  getPaymentClaimByOrder,
  normalizeTxRef,
  recordIdempotencyKey,
  registerPaymentClaim,
  type OcrExtractedPayload,
  type PaymentChannel,
} from '@/lib/paymentVault';

export const dynamic = 'force-dynamic';

const ALLOWED_PAYMENT_METHODS = new Set(['cod', 'card', 'instapay', 'vodafone_cash']);
const ALLOWED_STATUSES = new Set(['Pending Payment', 'Processing', 'Shipped', 'Delivered', 'Cancelled']);

export const POST = withSentinel('/api/v1/orders', 'backend', async (request: Request) => {
  const ip = getClientIp(request);

  if (isIpBlocked(ip)) {
    return NextResponse.json({ message: 'Access denied' }, { status: 403 });
  }

  // Prevent checkout spam / DoS (max 10 orders per hour per IP)
  const rl = checkRateLimit(`order_create_${ip}`, 10, 60 * 60 * 1000);
  if (!rl.allowed) {
    logSecurityEvent({
      severity: 'warning',
      event: 'ORDER_RATE_LIMIT',
      ip,
      path: 'POST /api/v1/orders',
      details: `Excessive order creation attempts blocked (${rl.retryAfterSeconds}s wait)`,
    });
    return NextResponse.json(
      { message: `Too many order requests. Please wait ${rl.retryAfterSeconds} seconds.` },
      { status: 429 }
    );
  }

  try {
    const contentLen = Number(request.headers.get('content-length') || 0);
    if (contentLen > 65536) {
      return NextResponse.json({ message: 'Request payload too large' }, { status: 413 });
    }

    // 1. Idempotency protection (stops double-charge / replay submissions)
    const idempotencyKey = request.headers.get('idempotency-key');
    const idemHit = checkIdempotencyKey(idempotencyKey);
    if (idemHit.exists && idemHit.orderNumber) {
      const existingOrder = getServerOrders().find((o) => o.id === idemHit.orderNumber);
      if (existingOrder) {
        return NextResponse.json({
          success: true,
          idempotent: true,
          message: 'Order already processed safely',
          data: {
            order_number: existingOrder.id,
            pricing: { total: existingOrder.total },
            payment: {
              method: existingOrder.payment,
              status: existingOrder.paymentStatus || 'pending',
            },
            status: existingOrder.status,
          },
        });
      }
    }

    const body = await request.json();

    const name = sanitizeText(body?.name, 100);
    const phone = sanitizeText(body?.phone, 24);
    const whatsappPhone = sanitizeText(body?.whatsapp_phone || '', 24);
    const email = sanitizeText(body?.email, 140);
    const governorate = sanitizeText(body?.governorate, 80);
    const city = sanitizeText(body?.city, 80);
    const address = sanitizeText(body?.address, 300);
    const notes = sanitizeText(body?.notes, 400);
    const gift_box = Boolean(body?.gift_box);
    const gift_note = sanitizeText(body?.gift_note, 200);
    const coupon_code = sanitizeText(body?.coupon_code, 32);
    const rawMethod = String(body?.payment_method || 'cod');
    const payment_method = (ALLOWED_PAYMENT_METHODS.has(rawMethod) ? rawMethod : 'cod') as PaymentChannel;

    // Strict input validation
    if (!name || name.length < 3 || !phone || !governorate || !address || address.length < 5) {
      return NextResponse.json(
        { message: 'Valid name, mobile number, governorate, and detailed address are required' },
        { status: 422 }
      );
    }

    const phoneDigits = phone.replace(/\D/g, '');
    const isFakePhone =
      /(\d)\1{6,}/.test(phoneDigits) ||
      phoneDigits.endsWith('12345678') ||
      phoneDigits.endsWith('87654321') ||
      phoneDigits === '01234567890';
    if (!isValidEgyptianPhone(phone) || isFakePhone) {
      return NextResponse.json(
        {
          message: 'Please enter a real Egyptian mobile number',
          message_ar: 'يرجى إدخال رقم موبايل مصري حقيقي وصحيح',
        },
        { status: 422 }
      );
    }

    if (email && !isValidEmail(email)) {
      return NextResponse.json({ message: 'Invalid email address' }, { status: 422 });
    }

    const items = body?.items;
    if (!items || !Array.isArray(items) || items.length === 0 || items.length > 25) {
      return NextResponse.json({ message: 'Cart must contain between 1 and 25 items' }, { status: 422 });
    }

    // Require zero-storage transfer proof for InstaPay & Vodafone Cash
    let screenshotHash: string | undefined;
    let referenceId = '';
    let senderPhone = '';
    let ocrPayload: OcrExtractedPayload | undefined;

    if (payment_method === 'instapay' || payment_method === 'vodafone_cash') {
      const proof = body?.payment_proof;
      if (!proof || typeof proof !== 'object') {
        return NextResponse.json(
          { message: 'Transfer screenshot verification is required for InstaPay and Vodafone Cash orders.' },
          { status: 422 }
        );
      }

      const cleanHash = typeof proof.screenshotHash === 'string' ? proof.screenshotHash.trim().toLowerCase() : '';
      if (!/^[a-f0-9]{64}$/.test(cleanHash)) {
        return NextResponse.json(
          { message: 'Invalid receipt cryptographic hash. Please re-upload your transfer screenshot.' },
          { status: 422 }
        );
      }
      screenshotHash = cleanHash;

      referenceId = normalizeTxRef(String(proof.referenceId || proof.ocr?.referenceId || ''));
      senderPhone = sanitizeText(proof.senderPhone || proof.ocr?.senderIdentifier || phone, 40);

      if (referenceId.length < 4 && !isValidEgyptianPhone(senderPhone)) {
        return NextResponse.json(
          { message: 'Please provide the transaction reference number or sender phone extracted from your receipt.' },
          { status: 422 }
        );
      }

      if (proof.ocr && typeof proof.ocr === 'object') {
        const confLevel =
          proof.ocr.channelConfidence === 'high' ||
          proof.ocr.channelConfidence === 'medium' ||
          proof.ocr.channelConfidence === 'low'
            ? proof.ocr.channelConfidence
            : undefined;
        const evidenceArr = Array.isArray(proof.ocr.channelEvidence)
          ? proof.ocr.channelEvidence
              .slice(0, 4)
              .map((tag: unknown) => sanitizeText(String(tag || ''), 48))
              .filter(Boolean)
          : undefined;

        ocrPayload = {
          detectedAmount:
            typeof proof.ocr.detectedAmount === 'number' && Number.isFinite(proof.ocr.detectedAmount)
              ? proof.ocr.detectedAmount
              : null,
          referenceId: normalizeTxRef(String(proof.ocr.referenceId || '')),
          senderIdentifier: sanitizeText(proof.ocr.senderIdentifier || '', 64),
          recipientMatched: Boolean(proof.ocr.recipientMatched),
          confidence: Math.min(100, Math.max(0, Number(proof.ocr.confidence) || 0)),
          channelDetected:
            proof.ocr.channelDetected === 'instapay' || proof.ocr.channelDetected === 'vodafone_cash'
              ? proof.ocr.channelDetected
              : 'unknown',
          channelConfidence: confLevel,
          channelEvidence: evidenceArr,
          rawTextLength: Math.max(0, Number(proof.ocr.rawTextLength) || 0),
          analyzedAt: new Date().toISOString(),
        };
      }

      if (
        ocrPayload?.channelDetected &&
        ocrPayload.channelDetected !== 'unknown' &&
        ocrPayload.channelDetected !== payment_method
      ) {
        logSecurityEvent({
          severity: 'warning',
          event: 'RECEIPT_CHANNEL_MISMATCH',
          ip,
          path: 'POST /api/v1/orders',
          details: `Blocked order: selected ${payment_method} but uploaded receipt detected as ${ocrPayload.channelDetected}`,
        });
        return NextResponse.json(
          {
            message:
              ocrPayload.channelDetected === 'instapay'
                ? 'App mismatch: uploaded screenshot was detected from InstaPay, not Vodafone Cash / Wallet. Please switch to InstaPay or upload the wallet receipt.'
                : 'App mismatch: uploaded screenshot was detected from Vodafone Cash / Mobile Wallet, not InstaPay. Please switch to Vodafone Cash or upload the InstaPay receipt.',
            message_ar:
              ocrPayload.channelDetected === 'instapay'
                ? 'تعارض في طريقة الدفع: صورة الإيصال تخص تطبيق انستاباي (InstaPay) وليس فودافون كاش. يرجى اختيار انستاباي أو رفع إيصال المحفظة الصحيح.'
                : 'تعارض في طريقة الدفع: صورة الإيصال تخص محفظة كاش (Vodafone Cash / المحافظ) وليس انستاباي. يرجى اختيار فودافون كاش أو رفع إيصال انستاباي الصحيح.',
          },
          { status: 422 }
        );
      }

      // Anti-replay: never accept duplicate screenshot hash or duplicate transaction reference
      const replayCheck = checkReplayViolation({
        screenshotHash,
        referenceId,
        ip,
      });
      if (replayCheck.blocked) {
        return NextResponse.json({ message: replayCheck.reason }, { status: 409 });
      }
    }

    // Validate optional GPS map coordinates and map URL safely
    let safeCoords: { lat: number; lng: number } | undefined;
    if (body?.map_coords && typeof body.map_coords === 'object') {
      const lat = Number(body.map_coords.lat);
      const lng = Number(body.map_coords.lng);
      if (Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
        safeCoords = { lat, lng };
      }
    }

    let safeMapUrl: string | undefined;
    if (typeof body?.map_url === 'string' && body.map_url.startsWith('https://www.google.com/maps')) {
      safeMapUrl = body.map_url.slice(0, 260);
    }

    const catalog = getServerCatalog();

    // Server-side price & STOCK recalculation (NEVER trust client prices or allow out-of-stock orders)
    let recalculatedSubtotal = 0;
    const validatedItems: Array<{
      product_id: number;
      product_slug: string;
      variant_id: number;
      name_en: string;
      name_ar: string;
      size_ml: number;
      price: number;
      quantity: number;
      subtotal: number;
      image: string;
    }> = [];

    for (const item of items) {
      const perfume = catalog.find(
        (p) => (p.id === item.product_id || p.slug === item.product_slug) && p.is_hidden !== true
      );

      if (!perfume) {
        logSecurityEvent({
          severity: 'warning',
          event: 'ORDER_TAMPERING_BLOCKED',
          ip,
          path: 'POST /api/v1/orders',
          details: `Order rejected: unknown or hidden product (${String(item.product_slug || item.product_id)})`,
        });
        return NextResponse.json(
          { message: 'One or more selected products are unavailable' },
          { status: 422 }
        );
      }

      const variant = perfume.variants?.find((v) => v.id === item.variant_id) || perfume.variants?.[0];
      if (!variant || !Number.isFinite(variant.price) || variant.price <= 0) {
        return NextResponse.json({ message: 'Invalid product variant' }, { status: 422 });
      }

      const rawQty = parseInt(String(item.quantity ?? 1), 10);
      if (!Number.isFinite(rawQty) || rawQty < 1 || rawQty > 50) {
        return NextResponse.json({ message: 'Quantity per item must be between 1 and 50' }, { status: 422 });
      }

      if ((variant.stock ?? 0) < rawQty) {
        return NextResponse.json(
          {
            message:
              (variant.stock ?? 0) <= 0
                ? `"${perfume.name_en}" is currently out of stock.`
                : `Only ${variant.stock} units left for "${perfume.name_en}".`,
          },
          { status: 422 }
        );
      }

      const price = variant.price;
      const itemSubtotal = price * rawQty;
      recalculatedSubtotal += itemSubtotal;

      validatedItems.push({
        product_id: perfume.id,
        product_slug: perfume.slug,
        variant_id: variant.id,
        name_en: perfume.name_en,
        name_ar: perfume.name_ar,
        size_ml: variant.size_ml,
        price,
        quantity: rawQty,
        subtotal: itemSubtotal,
        image: perfume.images?.bottle || perfume.images?.hero || '/images/products/la-fleur-du-nil-bottle.jpg',
      });
    }

    // Shipping fee lookup
    const govData =
      EGYPT_GOVERNORATES.find(
        (g) =>
          g.value === governorate ||
          g.name_en.toLowerCase() === governorate.toLowerCase() ||
          g.name_ar === governorate
      ) || EGYPT_GOVERNORATES[0];
    const storeSettings = getStoreSettings();
    const pmKey = payment_method as keyof typeof storeSettings.enabledPaymentMethods;
    if (storeSettings.enabledPaymentMethods && storeSettings.enabledPaymentMethods[pmKey] === false) {
      return NextResponse.json(
        {
          message: 'This payment method is currently disabled. Please choose another available method.',
          message_ar: 'طريقة الدفع المختارة غير متاحة حالياً، يرجى اختيار طريقة دفع أخرى.',
        },
        { status: 422 }
      );
    }

    const freeShippingThreshold = storeSettings.freeShippingThresholdEgp;
    const shippingFee =
      freeShippingThreshold > 0 && recalculatedSubtotal >= freeShippingThreshold
        ? 0
        : govData
        ? govData.fee
        : 65;

    // Gift box fee
    const giftFee = gift_box ? 150 : 0;

    // Dynamic coupon calculation from server database
    let discount = 0;
    let couponToConsume: string | null = null;
    if (coupon_code) {
      const codeUpper = coupon_code.toUpperCase();
      const serverCoupons = getServerCoupons();
      const matchingCoupon = serverCoupons.find((c) => c.code.toUpperCase() === codeUpper && c.is_active);

      const allowedMethods =
        matchingCoupon?.allowed_payment_methods && matchingCoupon.allowed_payment_methods.length > 0
          ? matchingCoupon.allowed_payment_methods
          : codeUpper === 'LVENUS10'
          ? (['instapay', 'vodafone_cash'] as const)
          : null;
      const paymentMethodEligible =
        !allowedMethods || (allowedMethods as readonly string[]).includes(payment_method);

      if (
        matchingCoupon &&
        paymentMethodEligible &&
        recalculatedSubtotal >= (matchingCoupon.min_order || 0) &&
        (!matchingCoupon.max_uses || matchingCoupon.used_count < matchingCoupon.max_uses)
      ) {
        if (matchingCoupon.type === 'percent') {
          discount = (recalculatedSubtotal * Math.min(95, matchingCoupon.value)) / 100;
        } else {
          discount = Math.min(matchingCoupon.value, recalculatedSubtotal);
        }
        couponToConsume = matchingCoupon.code;
      }
    }

    const total = Math.max(1, recalculatedSubtotal + shippingFee + giftFee - discount);

    // Reject obvious OCR amount manipulation if OCR extracted an amount much lower than order total
    if (
      (payment_method === 'instapay' || payment_method === 'vodafone_cash') &&
      ocrPayload?.detectedAmount &&
      ocrPayload.detectedAmount < total - 5
    ) {
      appendFinancialAudit({
        event: 'AMOUNT_MISMATCH_BLOCKED',
        orderNumber: 'PENDING',
        method: payment_method,
        amount: ocrPayload.detectedAmount,
        actor: 'customer',
        ip,
        details: `OCR detected ${ocrPayload.detectedAmount} EGP which is below required order total ${total} EGP`,
      });
      return NextResponse.json(
        {
          message: `The receipt amount (${ocrPayload.detectedAmount} EGP) does not match the required total (${total} EGP).`,
        },
        { status: 422 }
      );
    }

    // Cryptographically random unique 32-bit Order ID generated strictly on server (~4.3B keyspace)
    const existingIds = new Set(getServerOrders().map((o) => o.id));
    let orderNumber = '';
    for (let attempt = 0; attempt < 10; attempt++) {
      const candidate = `LV-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
      if (!existingIds.has(candidate)) {
        orderNumber = candidate;
        break;
      }
    }
    if (!orderNumber) {
      orderNumber = `LV-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
    }

    const computedMapUrl =
      safeMapUrl ||
      (safeCoords
        ? `https://www.google.com/maps?q=${safeCoords.lat},${safeCoords.lng}`
        : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address + ', ' + (govData ? govData.name_en : 'Cairo') + ', Egypt')}`);

    const initialOrderStatus: MaisonOrder['status'] =
      payment_method === 'cod' ? 'Processing' : 'Pending Payment';
    const initialPaymentStatus: NonNullable<MaisonOrder['paymentStatus']> =
      payment_method === 'cod'
        ? 'pending'
        : payment_method === 'card'
        ? 'pending_gateway'
        : 'pending_verification';

    const maisonOrder: MaisonOrder = {
      id: orderNumber,
      customer: name,
      phone,
      gov: `${govData ? govData.name_ar : 'القاهرة'} — ${city || address}`,
      items: validatedItems.map((i) => `${i.name_ar || i.name_en} (${i.size_ml}ml) × ${i.quantity}`).join(', '),
      items_detail: validatedItems.map((i) => ({
        product_id: i.product_id,
        product_slug: i.product_slug,
        variant_id: i.variant_id,
        name_en: i.name_en,
        name_ar: i.name_ar,
        size_ml: i.size_ml,
        price: i.price,
        quantity: i.quantity,
        image: i.image,
      })) as any,
      map_url: computedMapUrl,
      map_coords: safeCoords,
      total,
      payment:
        payment_method === 'cod'
          ? 'COD'
          : payment_method === 'instapay'
          ? 'InstaPay'
          : payment_method === 'vodafone_cash'
          ? 'Vodafone Cash'
          : 'Paymob Card',
      paymentStatus: initialPaymentStatus,
      paymentRef: referenceId || undefined,
      paymentSenderPhone: senderPhone || undefined,
      status: initialOrderStatus,
      date: new Date().toISOString().split('T')[0],
      is_new: true,
    };

    // 1. Save order persistently to disk
    saveServerOrder(maisonOrder);

    // Consume coupon usage ONLY after the order was persisted successfully
    if (couponToConsume) {
      try {
        incrementServerCouponUsage(couponToConsume);
      } catch {}
    }

    // 2. Register payment claim & attempt instant 1-to-1 SMS cross-match (and deduct stock if verified/COD)
    const claim = registerPaymentClaim({
      orderNumber,
      method: payment_method,
      expectedAmount: total,
      screenshotHash,
      referenceId,
      senderPhone,
      ocr: ocrPayload,
      itemsForStock: validatedItems.map((i) => ({
        product_id: i.product_id,
        product_slug: i.product_slug,
        variant_id: i.variant_id,
        quantity: i.quantity,
      })),
      ip,
    });

    const isInstantlyVerified =
      claim.verificationStatus === 'verified_matched' ||
      claim.verificationStatus === 'verified_gateway';

    const finalStatus: MaisonOrder['status'] =
      payment_method === 'cod' || isInstantlyVerified ? 'Processing' : 'Pending Payment';
    const finalPaymentStatus: NonNullable<MaisonOrder['paymentStatus']> =
      payment_method === 'cod'
        ? 'pending'
        : isInstantlyVerified
        ? 'paid_verified'
        : initialPaymentStatus;

    // 3. Log order creation in tamper-evident financial audit chain
    appendFinancialAudit({
      event: 'ORDER_CREATED',
      orderNumber,
      method: payment_method,
      amount: total,
      actor: 'customer',
      ip,
      details: `Order created (${validatedItems.length} items, paymentStatus=${finalPaymentStatus})`,
    });

    // 4. Record idempotency key
    recordIdempotencyKey(idempotencyKey, orderNumber);

    // 5. Register/update patron profile cleanly
    saveServerPatron({
      id: `patron_${Date.now()}`,
      name,
      phone,
      email: email || undefined,
      governorate: govData ? govData.name_en : 'Cairo',
      city: city || '',
      address,
      registeredAt: new Date().getFullYear().toString(),
    });

    // 5b. Mark any abandoned checkout record for this phone as recovered + dispatch Meta CAPI Purchase
    try {
      markAbandonedCheckoutRecovered(phone, orderNumber);
    } catch {}

    void dispatchMetaCapiPurchase({
      orderNumber,
      totalEgp: total,
      phone,
      email,
      city: city || (govData ? govData.name_en : 'Cairo'),
      ip,
      userAgent: request.headers.get('user-agent'),
      sourceUrl: request.headers.get('referer') || undefined,
      contentIds: validatedItems.map((i) => i.product_slug),
    });

    // 5c. Non-blocking Telegram Admin notification for new order / pending claim
    void import('@/lib/sentinel')
      .then((s) =>
        s.sendTelegramOwnerMessage(
          [
            `🛍️ طلب جديد (${orderNumber})`,
            `• العميل: ${name} (${govData ? govData.name_ar : 'القاهرة'}) | ${phone}${whatsappPhone && whatsappPhone !== phone ? ` | واتساب: ${whatsappPhone}` : ''}`,
            `• الإجمالي: ${total} ج.م | الدفع: ${payment_method}`,
            `• الحالة: ${finalStatus}${
              claim.verificationStatus === 'pending_verification'
                ? ' ⏳ (بانتظار مراجعة التحويل)'
                : ''
            }`,
          ].join('\n')
        )
      )
      .catch(() => {});

    // 6. Issue signed HttpOnly receipt cookie
    const existingReceiptCookie = parseCookieHeader(request, ORDER_RECEIPT_COOKIE_NAME);
    const updatedReceiptToken = createOrderReceiptToken(existingReceiptCookie, orderNumber);

    const orderRecord = {
      order_number: orderNumber,
      customer: {
        name,
        phone,
        email: email || null,
        governorate: govData ? govData.name_en : 'Cairo',
        governorate_ar: govData ? govData.name_ar : 'القاهرة',
        city: city || (govData ? govData.name_en : 'Cairo'),
        address,
        notes: notes || null,
      },
      gift: {
        enabled: gift_box,
        note: gift_note,
        fee: giftFee,
      },
      items: validatedItems,
      pricing: {
        subtotal: recalculatedSubtotal,
        shipping: shippingFee,
        discount,
        gift_fee: giftFee,
        total,
      },
      payment: {
        method: payment_method,
        status: finalPaymentStatus,
        verified: isInstantlyVerified,
        reference: referenceId || null,
      },
      status: finalStatus,
      created_at: new Date().toISOString(),
      eta_days: govData ? govData.eta_days : '1–2 days',
    };

    const response = NextResponse.json({
      success: true,
      message: 'Order created and persisted successfully',
      data: orderRecord,
    });
    response.cookies.set(
      ORDER_RECEIPT_COOKIE_NAME,
      updatedReceiptToken,
      buildSecureCookieOptions(30 * 24 * 60 * 60, 'lax')
    );
    return response;
  } catch (error: any) {
    throw error;
  }
});

// ADMIN ONLY: List all orders (contains PII: phones, addresses, GPS coordinates)
export async function GET(request: Request) {
  const denied = requireAdmin(request, 'List All Orders');
  if (denied) return denied;

  try {
    const orders = getServerOrders();
    return NextResponse.json({
      data: orders,
    });
  } catch (err) {
    return NextResponse.json({ message: 'Error retrieving orders', error: String(err) }, { status: 500 });
  }
}

// ADMIN ONLY: Update order fulfillment status (enforces payment guard on Pending Payment orders)
export async function PATCH(request: Request) {
  const denied = requireAdmin(request, 'Update Order Status');
  if (denied) return denied;

  try {
    const { orderId, status } = await request.json();
    if (!orderId || !ALLOWED_STATUSES.has(status)) {
      return NextResponse.json({ message: 'Valid orderId and status are required' }, { status: 422 });
    }

    const order = getServerOrders().find((o) => o.id === String(orderId));
    if (order && (status === 'Processing' || status === 'Shipped' || status === 'Delivered')) {
      const claim = getPaymentClaimByOrder(order.id);
      if (
        order.paymentStatus === 'pending_verification' &&
        claim &&
        claim.verificationStatus === 'pending_verification'
      ) {
        return NextResponse.json(
          {
            message:
              'Cannot move an unverified transfer order to fulfillment. Please verify/approve payment in Payment Vault first.',
          },
          { status: 409 }
        );
      }
    }

    const updated = updateServerOrderStatus(String(orderId), status);
    return NextResponse.json({
      success: true,
      data: updated,
    });
  } catch (err) {
    return NextResponse.json({ message: 'Error updating order', error: String(err) }, { status: 500 });
  }
}

// ADMIN ONLY: Delete an order
export async function DELETE(request: Request) {
  const denied = requireAdmin(request, 'Delete Order');
  if (denied) return denied;

  try {
    const { searchParams } = new URL(request.url);
    const id = searchParams.get('id');
    if (!id) {
      return NextResponse.json({ message: 'Order id is required' }, { status: 422 });
    }

    const updated = deleteServerOrder(id);
    return NextResponse.json({
      success: true,
      data: updated,
    });
  } catch (err) {
    return NextResponse.json({ message: 'Error deleting order', error: String(err) }, { status: 500 });
  }
}
