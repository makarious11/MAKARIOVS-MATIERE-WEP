import crypto from 'crypto';
import { NextResponse } from 'next/server';
import {
  checkRateLimit,
  getClientIp,
  isIpBlocked,
  logSecurityEvent,
  sanitizeText,
} from '@/lib/security';
import { recordIncomingSms } from '@/lib/paymentVault';
import { withSentinel } from '@/lib/sentinel';

export const dynamic = 'force-dynamic';

function timingSafeCompare(a: string, b: string): boolean {
  const ha = crypto.createHash('sha256').update(a).digest();
  const hb = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

/**
 * Authenticated SMS Webhook Endpoint for Android SMS Forwarder / MacroDroid / Tasker.
 * Fails closed (503) if PAYMENT_SMS_WEBHOOK_SECRET is not configured,
 * and rejects unauthenticated requests (401) using timing-safe comparison.
 */
export const POST = withSentinel('/api/v1/payments/sms-webhook', 'webhook', async (request: Request) => {
  const ip = getClientIp(request);
  if (isIpBlocked(ip)) {
    return NextResponse.json({ message: 'Access denied' }, { status: 403 });
  }

  const rl = checkRateLimit(`sms_webhook_${ip}`, 60, 5 * 60 * 1000);
  if (!rl.allowed) {
    return NextResponse.json({ message: 'Rate limit exceeded' }, { status: 429 });
  }

  const expectedSecret = process.env.PAYMENT_SMS_WEBHOOK_SECRET?.trim();
  if (!expectedSecret || expectedSecret.length < 16) {
    return NextResponse.json(
      {
        message:
          'SMS webhook is not configured. Set PAYMENT_SMS_WEBHOOK_SECRET (min 16 chars) in .env.local.',
      },
      { status: 503 }
    );
  }

  try {
    const body = await request.json();
    const authHeader = request.headers.get('authorization') || '';
    const bearer = authHeader.toLowerCase().startsWith('bearer ')
      ? authHeader.slice(7).trim()
      : '';
    const headerSecret = request.headers.get('x-webhook-secret') || bearer || String(body?.secret || '');

    if (!headerSecret || !timingSafeCompare(headerSecret, expectedSecret)) {
      logSecurityEvent({
        severity: 'critical',
        event: 'SMS_WEBHOOK_UNAUTHORIZED',
        ip,
        path: 'POST /api/v1/payments/sms-webhook',
        details: 'Rejected SMS webhook call with invalid secret',
      });
      return NextResponse.json({ message: 'Unauthorized webhook signature' }, { status: 401 });
    }

    const rawText = sanitizeText(body?.message || body?.text || body?.sms || body?.body || '', 600);
    if (!rawText || rawText.length < 6) {
      return NextResponse.json({ message: 'SMS message body is required' }, { status: 422 });
    }

    const senderHeader = sanitizeText(body?.sender || body?.from || '', 40).toLowerCase();
    let channelHint: 'instapay' | 'vodafone_cash' | 'unknown' = 'unknown';
    if (senderHeader.includes('instapay') || body?.channel === 'instapay') {
      channelHint = 'instapay';
    } else if (senderHeader.includes('vf') || senderHeader.includes('vodafone') || body?.channel === 'vodafone_cash') {
      channelHint = 'vodafone_cash';
    }

    const result = recordIncomingSms({
      rawText,
      channelHint,
      amountOverride: typeof body?.amount === 'number' ? body.amount : undefined,
      senderPhoneOverride: typeof body?.senderPhone === 'string' ? body.senderPhone : undefined,
      referenceOverride: typeof body?.referenceId === 'string' ? body.referenceId : undefined,
      source: 'webhook',
      ip,
    });

    return NextResponse.json({
      success: true,
      duplicate: result.duplicate,
      matchedOrderNumber: result.matchedOrderNumber || null,
      sms: {
        id: result.sms.id,
        channel: result.sms.channel,
        amount: result.sms.amount,
        referenceId: result.sms.referenceId,
        status: result.sms.status,
      },
    });
  } catch (err: any) {
    throw err;
  }
});
