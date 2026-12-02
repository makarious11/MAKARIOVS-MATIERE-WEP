import { NextResponse } from 'next/server';
import { getServerOrders } from '@/lib/serverDb';
import { getPaymentClaimByOrder } from '@/lib/paymentVault';
import { normalizePhone } from '@/lib/patronAuth';
import {
  checkRateLimit,
  getClientIp,
  hasOrderReceiptAccess,
  isIpBlocked,
  verifyAdminFromRequest,
  verifyPatronFromRequest,
} from '@/lib/security';

export const dynamic = 'force-dynamic';

/**
 * Live payment verification polling endpoint.
 * Full details (total, paymentMethod, rejectionReason) are only exposed to
 * the order owner (HttpOnly receipt cookie / matching patron session) or Admin.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ number: string }> }
) {
  const ip = getClientIp(request);
  if (isIpBlocked(ip)) {
    return NextResponse.json({ message: 'Access denied' }, { status: 403 });
  }

  const rl = checkRateLimit(`pay_status_${ip}`, 120, 5 * 60 * 1000);
  if (!rl.allowed) {
    return NextResponse.json({ message: 'Too many requests' }, { status: 429 });
  }

  const { number } = await params;
  const cleanNumber = String(number || '').trim().toUpperCase();
  if (!/^LV-[A-Z0-9]{4,14}$/.test(cleanNumber)) {
    return NextResponse.json({ message: 'Invalid order reference' }, { status: 400 });
  }

  const order = getServerOrders().find((o) => o.id.toUpperCase() === cleanNumber);
  if (!order) {
    return NextResponse.json({ message: 'Order not found' }, { status: 404 });
  }

  const isAdmin = verifyAdminFromRequest(request).authenticated;
  const hasReceipt = hasOrderReceiptAccess(request, cleanNumber);
  const patron = verifyPatronFromRequest(request);
  const isOwner = Boolean(
    patron.authenticated &&
      patron.phone &&
      order.phone &&
      normalizePhone(patron.phone) === normalizePhone(order.phone)
  );
  const authorizedDetails = isAdmin || hasReceipt || isOwner;

  const claim = getPaymentClaimByOrder(cleanNumber);
  const verified =
    order.paymentStatus === 'paid_verified' ||
    claim?.verificationStatus === 'verified_matched' ||
    claim?.verificationStatus === 'verified_admin' ||
    claim?.verificationStatus === 'verified_gateway' ||
    (order.payment === 'COD' && order.status !== 'Cancelled');

  const rejected =
    order.paymentStatus === 'rejected' ||
    claim?.verificationStatus === 'rejected' ||
    order.status === 'Cancelled';

  return NextResponse.json({
    data: {
      order_number: order.id,
      status: order.status,
      paymentMethod: authorizedDetails ? order.payment : null,
      paymentStatus: order.paymentStatus || (verified ? 'paid_verified' : 'pending_verification'),
      total: authorizedDetails ? order.total : null,
      verified,
      rejected,
      rejectionReason: authorizedDetails ? (claim?.rejectionReason || null) : null,
      verifiedAt: authorizedDetails ? (order.paymentVerifiedAt || claim?.verifiedAt || null) : null,
    },
  });
}
