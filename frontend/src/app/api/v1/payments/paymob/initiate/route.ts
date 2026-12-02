import { NextResponse } from 'next/server';
import { getServerOrders } from '@/lib/serverDb';
import { appendFinancialAudit } from '@/lib/paymentVault';
import {
  checkRateLimit,
  getClientIp,
  hasOrderReceiptAccess,
  isIpBlocked,
  logSecurityEvent,
} from '@/lib/security';

export const dynamic = 'force-dynamic';

const PAYMOB_BASE = 'https://accept.paymob.com/api';

/**
 * Initiates a real 3D-Secure Paymob Egypt card session (Visa / Mastercard / Meeza).
 * Strictly reads authoritative order amount from server DB (never accepts client price).
 * Fails closed (503) if Paymob merchant credentials are not configured in .env.local.
 */
export async function POST(request: Request) {
  const ip = getClientIp(request);
  if (isIpBlocked(ip)) {
    return NextResponse.json({ message: 'Access denied' }, { status: 403 });
  }

  const rl = checkRateLimit(`paymob_init_${ip}`, 20, 15 * 60 * 1000);
  if (!rl.allowed) {
    return NextResponse.json({ message: 'Rate limit exceeded' }, { status: 429 });
  }

  const apiKey = process.env.PAYMOB_API_KEY?.trim();
  const integrationId = process.env.PAYMOB_INTEGRATION_ID?.trim();
  const iframeId = process.env.PAYMOB_IFRAME_ID?.trim();

  if (!apiKey || !integrationId || !iframeId) {
    return NextResponse.json(
      {
        code: 'GATEWAY_NOT_CONFIGURED',
        message:
          'Paymob Egypt card gateway is not yet configured on this server. Set PAYMOB_API_KEY, PAYMOB_INTEGRATION_ID, PAYMOB_IFRAME_ID, and PAYMOB_HMAC_SECRET in .env.local.',
      },
      { status: 503 }
    );
  }

  try {
    const body = await request.json();
    const orderNumber = String(body?.order_number || '').trim().toUpperCase();
    if (!/^LV-[A-Z0-9]{4,14}$/.test(orderNumber)) {
      return NextResponse.json({ message: 'Invalid order reference' }, { status: 400 });
    }

    // Verify buyer owns the receipt cookie for this order
    if (!hasOrderReceiptAccess(request, orderNumber)) {
      logSecurityEvent({
        severity: 'warning',
        event: 'PAYMOB_INIT_UNAUTHORIZED_ORDER',
        ip,
        path: 'POST /api/v1/payments/paymob/initiate',
        details: `Caller attempted Paymob init without receipt token for ${orderNumber}`,
      });
      return NextResponse.json({ message: 'Unauthorized order payment session' }, { status: 403 });
    }

    const order = getServerOrders().find((o) => o.id.toUpperCase() === orderNumber);
    if (!order) {
      return NextResponse.json({ message: 'Order not found' }, { status: 404 });
    }
    if (order.paymentStatus === 'paid_verified') {
      return NextResponse.json({ message: 'Order is already paid' }, { status: 409 });
    }

    const amountCents = Math.round(order.total * 100);

    // 1. Auth token
    const authRes = await fetch(`${PAYMOB_BASE}/auth/tokens`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ api_key: apiKey }),
    });
    const authJson = await authRes.json();
    const authToken = authJson?.token;
    if (!authRes.ok || !authToken) {
      return NextResponse.json({ message: 'Paymob authentication failed' }, { status: 502 });
    }

    // 2. Register Paymob order
    const orderRes = await fetch(`${PAYMOB_BASE}/ecommerce/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        auth_token: authToken,
        delivery_needed: 'false',
        amount_cents: amountCents,
        currency: 'EGP',
        merchant_order_id: order.id,
        items: [],
      }),
    });
    const orderJson = await orderRes.json();
    const paymobOrderId = orderJson?.id;
    if (!orderRes.ok || !paymobOrderId) {
      return NextResponse.json({ message: 'Paymob order registration failed' }, { status: 502 });
    }

    // 3. Payment key (1-hour expiration, EGP, local integration ID)
    const nameParts = (order.customer || 'LVENUS Patron').trim().split(/\s+/);
    const firstName = nameParts[0] || 'Patron';
    const lastName = nameParts.slice(1).join(' ') || 'Egypt';

    const keyRes = await fetch(`${PAYMOB_BASE}/acceptance/payment_keys`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        auth_token: authToken,
        amount_cents: amountCents,
        expiration: 3600,
        order_id: paymobOrderId,
        billing_data: {
          apartment: 'NA',
          email: 'patron@lvenus.com',
          floor: 'NA',
          first_name: firstName,
          street: order.gov || 'Cairo',
          building: 'NA',
          phone_number: order.phone || '+201000000000',
          shipping_method: 'PKG',
          postal_code: 'NA',
          city: (order.gov || 'Cairo').split('—')[0]?.trim() || 'Cairo',
          country: 'EGY',
          last_name: lastName,
          state: (order.gov || 'Cairo').split('—')[0]?.trim() || 'Cairo',
        },
        currency: 'EGP',
        integration_id: Number(integrationId),
      }),
    });
    const keyJson = await keyRes.json();
    const paymentToken = keyJson?.token;
    if (!keyRes.ok || !paymentToken) {
      return NextResponse.json({ message: 'Paymob payment key generation failed' }, { status: 502 });
    }

    const iframeUrl = `https://accept.paymob.com/api/acceptance/iframes/${iframeId}?payment_token=${paymentToken}`;

    appendFinancialAudit({
      event: 'PAYMOB_INITIATED',
      orderNumber: order.id,
      method: 'card',
      amount: order.total,
      actor: 'system',
      ip,
      details: `Paymob 3DS session created (paymobOrderId=${paymobOrderId})`,
    });

    return NextResponse.json({
      success: true,
      iframeUrl,
      paymobOrderId,
    });
  } catch (err: any) {
    return NextResponse.json(
      { message: 'Paymob gateway error', error: err?.message || String(err) },
      { status: 500 }
    );
  }
}
