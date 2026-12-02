import { NextResponse } from 'next/server';
import {
  checkRateLimit,
  getClientIp,
  isIpBlocked,
  isValidEgyptianPhone,
  logSecurityEvent,
  recordFailedAdminLogin,
  requireAdmin,
  verifyAdminMasterKey,
} from '@/lib/security';
import {
  getMerchantReceiverConfig,
  toAsciiDigits,
  updateMerchantReceiverConfig,
} from '@/lib/paymentVault';

export const dynamic = 'force-dynamic';

/**
 * PUBLIC READ: Returns HMAC-SHA256 verified official InstaPay IPA,
 * Wallet number, and official Account Holder Names for checkout display.
 */
export async function GET(request: Request) {
  const ip = getClientIp(request);
  if (isIpBlocked(ip)) {
    return NextResponse.json({ message: 'Access denied' }, { status: 403 });
  }

  const cfg = getMerchantReceiverConfig();
  return NextResponse.json({
    data: {
      instapayAddress: cfg.instapayAddress,
      instapayAccountName: cfg.instapayAccountName,
      walletNumber: cfg.walletNumber,
      walletAccountName: cfg.walletAccountName,
      integrityVerified: Boolean(cfg.integrityVerified),
      updatedAt: cfg.updatedAt,
    },
  });
}

/**
 * ADMIN STEP-UP PROTECTED WRITE:
 * Changing receiving InstaPay / Vodafone Cash credentials requires:
 * 1) Valid Admin HttpOnly session
 * 2) Re-entering the Admin Master Key (Step-Up Verification)
 * 3) Strict format validation + HMAC-SHA256 signing + audit log
 */
export async function POST(request: Request) {
  const denied = requireAdmin(request, 'Update Payment Receiver Credentials');
  if (denied) return denied;

  const ip = getClientIp(request);
  const rl = checkRateLimit(`receiver_cfg_${ip}`, 5, 60 * 60 * 1000);
  if (!rl.allowed) {
    return NextResponse.json(
      { message: `Too many receiver credential updates. Wait ${rl.retryAfterSeconds}s.` },
      { status: 429 }
    );
  }

  try {
    const body = await request.json();
    const masterKey = typeof body?.masterKey === 'string' ? body.masterKey : '';
    const instapayAddress = typeof body?.instapayAddress === 'string' ? body.instapayAddress.trim() : '';
    const instapayAccountName = typeof body?.instapayAccountName === 'string' ? body.instapayAccountName.trim() : '';
    const walletNumberRaw = typeof body?.walletNumber === 'string' ? body.walletNumber.trim() : '';
    const walletAccountName = typeof body?.walletAccountName === 'string' ? body.walletAccountName.trim() : '';

    // Step-up authentication: verify Admin Master Key again before mutating financial accounts
    const keyCheck = verifyAdminMasterKey(masterKey);
    if (!keyCheck.valid) {
      recordFailedAdminLogin(ip);
      logSecurityEvent({
        severity: 'critical',
        event: 'RECEIVER_CONFIG_STEPUP_FAILED',
        ip,
        path: 'POST /api/v1/payments/receiver-settings',
        details: 'Blocked attempt to change official InstaPay/Wallet receiving numbers with wrong Master Key',
      });
      return NextResponse.json(
        {
          message: 'Invalid Admin Master Key. Step-up verification failed.',
          message_ar: 'مفتاح المرور السري غير صحيح. تم رفض تعديل حسابات الاستقبال للحماية.',
        },
        { status: 401 }
      );
    }

    const cleanWallet = toAsciiDigits(walletNumberRaw).replace(/[\s-]/g, '');
    if (!isValidEgyptianPhone(cleanWallet)) {
      return NextResponse.json(
        {
          message: 'Wallet number must be a valid Egyptian mobile number (e.g. 010/011/012/015xxxxxxxx).',
          message_ar: 'رقم المحفظة يجب أن يكون رقم موبايل مصري صحيح (11 رقم).',
        },
        { status: 422 }
      );
    }

    const validIpa = /^[a-zA-Z0-9._-]{2,64}@[a-zA-Z0-9.-]{2,40}$/.test(instapayAddress) || isValidEgyptianPhone(instapayAddress);
    if (!validIpa) {
      return NextResponse.json(
        {
          message: 'InstaPay address must be a valid IPA handle (e.g. name@instapay) or Egyptian mobile.',
          message_ar: 'عنوان انستاباي يجب أن يكون بصيغة IPA صحيحة (مثال: lvenus@instapay) أو رقم موبايل مصري.',
        },
        { status: 422 }
      );
    }

    if (instapayAccountName.length < 2 || walletAccountName.length < 2) {
      return NextResponse.json(
        {
          message: 'Account holder names for both InstaPay and Wallet are required so customers can verify recipient name.',
          message_ar: 'يجب كتابة اسم صاحب حساب انستاباي واسم صاحب المحفظة ليتأكد العميل منهما قبل التحويل.',
        },
        { status: 422 }
      );
    }

    const updated = updateMerchantReceiverConfig({
      instapayAddress,
      instapayAccountName,
      walletNumber: cleanWallet,
      walletAccountName,
      adminIp: ip,
    });

    return NextResponse.json({
      success: true,
      data: {
        instapayAddress: updated.instapayAddress,
        instapayAccountName: updated.instapayAccountName,
        walletNumber: updated.walletNumber,
        walletAccountName: updated.walletAccountName,
        integrityVerified: updated.integrityVerified,
        updatedAt: updated.updatedAt,
      },
    });
  } catch (err: any) {
    return NextResponse.json(
      { message: 'Failed to update receiver settings', error: err?.message || String(err) },
      { status: 500 }
    );
  }
}
