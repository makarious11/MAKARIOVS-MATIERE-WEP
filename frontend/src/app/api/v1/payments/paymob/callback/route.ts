import crypto from 'crypto';
import { NextResponse } from 'next/server';
import {
  appendFinancialAudit,
  markOrderPaidViaPaymob,
} from '@/lib/paymentVault';
import { getClientIp, logSecurityEvent } from '@/lib/security';
import { withSentinel } from '@/lib/sentinel';

export const dynamic = 'force-dynamic';

const PAYMOB_HMAC_KEYS = [
  'amount_cents',
  'created_at',
  'currency',
  'error_occured',
  'has_parent_transaction',
  'id',
  'integration_id',
  'is_3d_secure',
  'is_auth',
  'is_capture',
  'is_refunded',
  'is_standalone_payment',
  'is_voided',
  'order',
  'owner',
  'pending',
  'source_data_pan',
  'source_data_sub_type',
  'source_data_type',
  'success',
] as const;

function verifyPaymobHmac(flatData: Record<string, string>, receivedHmac: string, secret: string): boolean {
  if (!receivedHmac || !secret) return false;
  const concatenated = PAYMOB_HMAC_KEYS.map((k) => flatData[k] ?? '').join('');
  const calculated = crypto.createHmac('sha512', secret).update(concatenated).digest('hex');

  const bufA = Buffer.from(calculated.toLowerCase(), 'utf8');
  const bufB = Buffer.from(receivedHmac.toLowerCase(), 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Paymob Server-to-Server Transaction Processed Callback (POST)
 * Verifies official 20-key HMAC-SHA512 signature & exact amount_cents before confirming order.
 */
export const POST = withSentinel('/api/v1/payments/paymob/callback', 'webhook', async (request: Request) => {
  const ip = getClientIp(request);
  const secret = process.env.PAYMOB_HMAC_SECRET?.trim() || '';
  if (!secret) {
    return NextResponse.json({ message: 'Paymob HMAC secret not configured' }, { status: 503 });
  }

  try {
    const url = new URL(request.url);
    const body = await request.json();
    const obj = body?.obj || body;
    const receivedHmac = String(url.searchParams.get('hmac') || body?.hmac || '');

    const flat: Record<string, string> = {
      amount_cents: String(obj?.amount_cents ?? ''),
      created_at: String(obj?.created_at ?? ''),
      currency: String(obj?.currency ?? ''),
      error_occured: String(obj?.error_occured ?? ''),
      has_parent_transaction: String(obj?.has_parent_transaction ?? ''),
      id: String(obj?.id ?? ''),
      integration_id: String(obj?.integration_id ?? ''),
      is_3d_secure: String(obj?.is_3d_secure ?? ''),
      is_auth: String(obj?.is_auth ?? ''),
      is_capture: String(obj?.is_capture ?? ''),
      is_refunded: String(obj?.is_refunded ?? ''),
      is_standalone_payment: String(obj?.is_standalone_payment ?? ''),
      is_voided: String(obj?.is_voided ?? ''),
      order: String(typeof obj?.order === 'object' ? obj?.order?.id : obj?.order ?? ''),
      owner: String(obj?.owner ?? ''),
      pending: String(obj?.pending ?? ''),
      source_data_pan: String(obj?.source_data?.pan ?? obj?.['source_data.pan'] ?? ''),
      source_data_sub_type: String(obj?.source_data?.sub_type ?? obj?.['source_data.sub_type'] ?? ''),
      source_data_type: String(obj?.source_data?.type ?? obj?.['source_data.type'] ?? ''),
      success: String(obj?.success ?? ''),
    };

    if (!verifyPaymobHmac(flat, receivedHmac, secret)) {
      logSecurityEvent({
        severity: 'critical',
        event: 'PAYMOB_HMAC_TAMPERING',
        ip,
        path: 'POST /api/v1/payments/paymob/callback',
        details: `Invalid Paymob HMAC-SHA512 signature for transaction ${flat.id}`,
      });
      appendFinancialAudit({
        event: 'PAYMOB_HMAC_REJECTED',
        orderNumber: String(obj?.order?.merchant_order_id || 'UNKNOWN'),
        method: 'card',
        amount: Number(flat.amount_cents || 0) / 100,
        actor: 'paymob',
        ip,
        details: `Rejected Paymob callback due to invalid HMAC signature`,
      });
      return NextResponse.json({ message: 'Invalid HMAC signature' }, { status: 403 });
    }

    const orderNumber = String(obj?.order?.merchant_order_id || obj?.merchant_order_id || '').toUpperCase();
    const isSuccess = obj?.success === true || String(obj?.success) === 'true';
    const isPending = obj?.pending === true || String(obj?.pending) === 'true';
    const isError = obj?.error_occured === true || String(obj?.error_occured) === 'true';

    if (isSuccess && !isPending && !isError && orderNumber) {
      const res = markOrderPaidViaPaymob({
        orderNumber,
        amountCents: Number(obj?.amount_cents || 0),
        transactionId: String(obj?.id || ''),
        ip,
      });
      if (!res.ok) {
        return NextResponse.json({ message: res.error || 'Verification failed' }, { status: 422 });
      }
    }

    return NextResponse.json({ received: true });
  } catch (err: any) {
    throw err;
  }
});

/**
 * Paymob Browser Redirect Response Callback (GET)
 * Verifies HMAC from query params and redirects user to verification/success screen.
 */
export async function GET(request: Request) {
  const ip = getClientIp(request);
  const url = new URL(request.url);
  const secret = process.env.PAYMOB_HMAC_SECRET?.trim() || '';
  const orderNumber = String(url.searchParams.get('merchant_order_id') || '').toUpperCase();
  const receivedHmac = String(url.searchParams.get('hmac') || '');

  const flat: Record<string, string> = {
    amount_cents: url.searchParams.get('amount_cents') || '',
    created_at: url.searchParams.get('created_at') || '',
    currency: url.searchParams.get('currency') || '',
    error_occured: url.searchParams.get('error_occured') || '',
    has_parent_transaction: url.searchParams.get('has_parent_transaction') || '',
    id: url.searchParams.get('id') || '',
    integration_id: url.searchParams.get('integration_id') || '',
    is_3d_secure: url.searchParams.get('is_3d_secure') || '',
    is_auth: url.searchParams.get('is_auth') || '',
    is_capture: url.searchParams.get('is_capture') || '',
    is_refunded: url.searchParams.get('is_refunded') || '',
    is_standalone_payment: url.searchParams.get('is_standalone_payment') || '',
    is_voided: url.searchParams.get('is_voided') || '',
    order: url.searchParams.get('order') || '',
    owner: url.searchParams.get('owner') || '',
    pending: url.searchParams.get('pending') || '',
    source_data_pan: url.searchParams.get('source_data.pan') || '',
    source_data_sub_type: url.searchParams.get('source_data.sub_type') || '',
    source_data_type: url.searchParams.get('source_data.type') || '',
    success: url.searchParams.get('success') || '',
  };

  if (secret && receivedHmac && verifyPaymobHmac(flat, receivedHmac, secret)) {
    if (flat.success === 'true' && flat.pending !== 'true' && flat.error_occured !== 'true' && orderNumber) {
      markOrderPaidViaPaymob({
        orderNumber,
        amountCents: Number(flat.amount_cents || 0),
        transactionId: flat.id,
        ip,
      });
    }
  }

  const target = orderNumber ? `/orders/verify/${encodeURIComponent(orderNumber)}` : '/shop';
  return NextResponse.redirect(new URL(target, url.origin));
}
