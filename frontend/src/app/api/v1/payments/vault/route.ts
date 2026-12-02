import { NextResponse } from 'next/server';
import { getClientIp, requireAdmin, sanitizeText } from '@/lib/security';
import {
  adminVerifyPaymentClaim,
  getFinancialAuditLog,
  getMerchantReceiverConfig,
  getPaymentClaims,
  getPaymentMethodBreakdown,
  getSmsLedger,
  recordIncomingSms,
  verifyFinancialAuditChain,
} from '@/lib/paymentVault';
import { getSqlDatabaseTelemetry } from '@/lib/sqlDatabase';

export const dynamic = 'force-dynamic';

/**
 * ADMIN ONLY: Financial Vault overview, payment method breakdown,
 * pending transfer claims, SMS ledger, and tamper-evident audit chain.
 */
export async function GET(request: Request) {
  const denied = requireAdmin(request, 'Access Financial Vault');
  if (denied) return denied;

  const breakdown = getPaymentMethodBreakdown();
  const claims = getPaymentClaims().slice(0, 150);
  const smsLedger = getSmsLedger().slice(0, 150);
  const auditLog = getFinancialAuditLog().slice(0, 150);
  const chainIntegrity = verifyFinancialAuditChain();
  const dbTelemetry = getSqlDatabaseTelemetry();
  const receiverCfg = getMerchantReceiverConfig();

  const paymobConfigured = Boolean(
    process.env.PAYMOB_API_KEY?.trim() &&
      process.env.PAYMOB_INTEGRATION_ID?.trim() &&
      process.env.PAYMOB_IFRAME_ID?.trim()
  );
  const smsWebhookConfigured = Boolean(
    process.env.PAYMENT_SMS_WEBHOOK_SECRET && process.env.PAYMENT_SMS_WEBHOOK_SECRET.trim().length >= 16
  );

  return NextResponse.json({
    data: {
      breakdown,
      claims,
      smsLedger,
      auditLog,
      chainIntegrity,
      dbTelemetry,
      gatewayStatus: {
        paymobConfigured,
        paymobHmacConfigured: Boolean(process.env.PAYMOB_HMAC_SECRET?.trim()),
        smsWebhookConfigured,
        instapayAddress: receiverCfg.instapayAddress,
        instapayAccountName: receiverCfg.instapayAccountName,
        walletNumber: receiverCfg.walletNumber,
        walletAccountName: receiverCfg.walletAccountName,
        receiverIntegrityVerified: Boolean(receiverCfg.integrityVerified),
        receiverUpdatedAt: receiverCfg.updatedAt,
      },
    },
  });
}

export async function POST(request: Request) {
  const denied = requireAdmin(request, 'Mutate Financial Vault');
  if (denied) return denied;

  const ip = getClientIp(request);

  try {
    const body = await request.json();
    const action = String(body?.action || '');

    if (action === 'paste_sms') {
      const rawText = sanitizeText(body?.rawText || '', 600);
      if (!rawText || rawText.length < 5) {
        return NextResponse.json({ message: 'Please paste the confirmation SMS text' }, { status: 422 });
      }
      const channelHint =
        body?.channel === 'instapay' || body?.channel === 'vodafone_cash' ? body.channel : 'unknown';

      const result = recordIncomingSms({
        rawText,
        channelHint,
        source: 'admin_paste',
        ip,
      });

      return NextResponse.json({
        success: true,
        data: result,
      });
    }

    if (action === 'approve_claim' || action === 'reject_claim') {
      const orderNumber = sanitizeText(body?.orderNumber || '', 32).toUpperCase();
      const reason = sanitizeText(body?.reason || '', 200);
      if (!orderNumber) {
        return NextResponse.json({ message: 'Order number is required' }, { status: 422 });
      }

      const updated = adminVerifyPaymentClaim(
        orderNumber,
        action === 'approve_claim' ? 'approve' : 'reject',
        ip,
        reason
      );

      return NextResponse.json({
        success: true,
        data: updated,
      });
    }

    return NextResponse.json({ message: 'Unknown financial vault action' }, { status: 400 });
  } catch (err: any) {
    return NextResponse.json(
      { message: 'Financial vault error', error: err?.message || String(err) },
      { status: 500 }
    );
  }
}
