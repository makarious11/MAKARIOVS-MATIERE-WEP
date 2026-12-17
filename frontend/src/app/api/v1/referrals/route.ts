import crypto from 'crypto';
import { NextResponse } from 'next/server';
import { getServerCoupons, getServerOrders, saveServerCoupon } from '@/lib/serverDb';
import {
  checkRateLimit,
  getClientIp,
  hasOrderReceiptAccess,
  isIpBlocked,
  sanitizeText,
} from '@/lib/security';

export const dynamic = 'force-dynamic';

/**
 * Generates (or retrieves) a deterministic 10% customer referral coupon for a real order.
 * Prevents abuse by:
 * 1) Requiring the order to exist on the server (and preferring verified receipt cookie)
 * 2) Generating exactly ONE deterministic code per orderNumber (max 5 uses, min order 500 EGP).
 */
export async function POST(request: Request) {
  const ip = getClientIp(request);
  if (isIpBlocked(ip)) {
    return NextResponse.json({ message: 'Access denied' }, { status: 403 });
  }

  const rl = checkRateLimit(`referral_gen_${ip}`, 10, 60 * 60 * 1000);
  if (!rl.allowed) {
    return NextResponse.json({ message: 'Too many requests' }, { status: 429 });
  }

  try {
    const body = await request.json().catch(() => ({}));
    const orderNumber = sanitizeText(body?.orderNumber || '', 32).toUpperCase();
    if (!orderNumber || !/^LV-[A-Z0-9-]+$/i.test(orderNumber)) {
      return NextResponse.json({ message: 'Valid orderNumber is required' }, { status: 422 });
    }

    const orderExists = getServerOrders().some((o) => o.id.toUpperCase() === orderNumber);
    const hasCookie = hasOrderReceiptAccess(request, orderNumber);
    if (!orderExists && !hasCookie) {
      return NextResponse.json({ message: 'Order not found' }, { status: 404 });
    }

    // Deterministic 5-char suffix from orderNumber
    const hash = crypto.createHash('sha256').update(`lvenus-ref:${orderNumber}`).digest('hex').slice(0, 5).toUpperCase();
    const code = `VENUS-${hash}`;

    const existing = getServerCoupons().find((c) => c.code.toUpperCase() === code);
    if (existing) {
      return NextResponse.json({
        success: true,
        code: existing.code,
        discountPercent: existing.value,
        minOrder: existing.min_order,
        maxUses: existing.max_uses,
        usedCount: existing.used_count,
      });
    }

    const updatedCoupons = saveServerCoupon({
      code,
      type: 'percent',
      value: 10,
      min_order: 500,
      max_uses: 5,
      is_active: true,
      description: `كود إحالة عميل للطلب ${orderNumber} — خصم 10% للأصدقاء`,
    });
    const created = updatedCoupons.find((c) => c.code.toUpperCase() === code);

    return NextResponse.json({
      success: true,
      code: created?.code || code,
      discountPercent: created?.value ?? 10,
      minOrder: created?.min_order ?? 500,
      maxUses: created?.max_uses ?? 5,
      usedCount: created?.used_count ?? 0,
    });
  } catch {
    return NextResponse.json({ message: 'Unable to generate referral code' }, { status: 500 });
  }
}
