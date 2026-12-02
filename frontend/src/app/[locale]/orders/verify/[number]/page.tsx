'use client';

import React, { use, useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useLocale } from 'next-intl';
import {
  Clock,
  CheckCircle2,
  XCircle,
  RefreshCw,
  ShieldCheck,
  MessageCircle,
  ArrowRight,
  Lock,
} from 'lucide-react';
import { BotanicalPattern } from '@/components/ui/BotanicalPattern';
import { WaxSeal } from '@/components/ui/WaxSeal';
import { playLuxuryChime, updateOrderStatusInStorage } from '@/lib/orders';

interface VerifyPageProps {
  params: Promise<{ locale?: string; number: string }>;
}

interface PaymentStatusData {
  order_number: string;
  status: string;
  paymentMethod: string;
  paymentStatus: string;
  total: number;
  verified: boolean;
  rejected: boolean;
  rejectionReason?: string | null;
  verifiedAt?: string | null;
}

export default function OrderVerificationWaitPage({ params }: VerifyPageProps) {
  const resolved = use(params);
  const orderNumber = (resolved?.number || '').toUpperCase();
  const pathname = usePathname();
  const locale = useLocale();
  const router = useRouter();
  const isArabic = locale === 'ar' || resolved?.locale === 'ar' || Boolean(pathname?.startsWith('/ar'));

  const [state, setState] = useState<PaymentStatusData | null>(null);
  const [checking, setChecking] = useState(true);
  const [lastChecked, setLastChecked] = useState<string>('');

  const fetchStatus = useCallback(async () => {
    if (!orderNumber) return;
    try {
      const res = await fetch(`/api/v1/orders/${encodeURIComponent(orderNumber)}/payment-status`, {
        cache: 'no-store',
      });
      if (res.ok) {
        const json = await res.json();
        const data: PaymentStatusData | undefined = json?.data;
        if (data) {
          setState((prev) => {
            if (data.verified && prev && !prev.verified) {
              playLuxuryChime();
              updateOrderStatusInStorage(orderNumber, 'Processing');
            }
            return data;
          });
          setLastChecked(new Date().toLocaleTimeString());
        }
      }
    } catch {
    } finally {
      setChecking(false);
    }
  }, [orderNumber]);

  useEffect(() => {
    fetchStatus();
    const timer = setInterval(fetchStatus, 4000);
    return () => clearInterval(timer);
  }, [fetchStatus]);

  const isVerified = Boolean(state?.verified);
  const isRejected = Boolean(state?.rejected);

  return (
    <div
      dir={isArabic ? 'rtl' : 'ltr'}
      className="relative min-h-screen bg-[#FBF6EE] dark:bg-[#17040A] text-[#14110F] dark:text-[#FBF6EE] pt-36 pb-24 flex items-center justify-center transition-colors duration-300"
    >
      <BotanicalPattern opacity={0.05} />

      <div className="relative z-10 max-w-xl w-full mx-auto px-4">
        <div className="p-8 sm:p-10 rounded-3xl bg-[#F2E6D5]/75 dark:bg-[#260711] border border-[#B08D57]/40 shadow-2xl text-center space-y-6">
          <div className="flex justify-center">
            {isVerified ? (
              <div className="w-20 h-20 rounded-full bg-emerald-500/15 border-2 border-emerald-500 flex items-center justify-center text-emerald-500">
                <CheckCircle2 size={42} />
              </div>
            ) : isRejected ? (
              <div className="w-20 h-20 rounded-full bg-red-500/15 border-2 border-red-500 flex items-center justify-center text-red-500">
                <XCircle size={42} />
              </div>
            ) : (
              <div className="relative">
                <WaxSeal size={88} />
                <div className="absolute -bottom-1 -right-1 w-8 h-8 rounded-full bg-[#6B0F26] border border-[#B08D57] flex items-center justify-center text-[#FBF6EE] shadow-md">
                  <Clock size={15} className="animate-spin" />
                </div>
              </div>
            )}
          </div>

          <div className="space-y-2">
            <span className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-[#B08D57]/15 border border-[#B08D57]/35 text-[11px] font-display uppercase tracking-widest text-[#8C6E3D] dark:text-[#DFCA9B]">
              <Lock size={12} />
              <span>
                {isVerified
                  ? (isArabic ? 'تمت المطابقة والتحقق البنكي بنجاح' : 'Transfer Matched & Verified')
                  : isRejected
                  ? (isArabic ? 'تعذر تأكيد التحويل' : 'Transfer Verification Declined')
                  : (isArabic ? 'الطلب معلق — جاري التحقق من التحويل' : 'Order Pending — Awaiting Verification')}
              </span>
            </span>

            <h1 className="font-display text-2xl sm:text-4xl uppercase tracking-wider text-[#14110F] dark:text-[#FBF6EE]">
              {isVerified
                ? (isArabic ? 'تم قبول طلبك وتأكيد الدفع' : 'Payment Confirmed & Order Accepted')
                : isRejected
                ? (isArabic ? 'تم إيقاف الطلب مؤقتاً' : 'Payment Could Not Be Verified')
                : (isArabic ? 'بانتظار مطابقة رسالة التحويل' : 'Pending SMS & Receipt Match')}
            </h1>

            <p className="text-xs sm:text-sm text-[#3A332D]/80 dark:text-[#DFCA9B]/85 leading-relaxed max-w-md mx-auto">
              {isVerified
                ? isArabic
                  ? 'تمت مطابقة بيانات الإيصال مع إشعار الاستلام البنكي لدينا بنجاح، وبدأ الأتيليه الآن في تجهيز طلبك.'
                  : 'Your transfer receipt matched our incoming payment ledger. Our atelier has now begun preparing your order.'
                : isRejected
                ? state?.rejectionReason ||
                  (isArabic
                    ? 'لم تتطابق بيانات التحويل أو تم رفض الإيصال. يرجى التواصل مع خدمة العملاء لمراجعة العملية.'
                    : 'The transfer details could not be matched. Please contact our concierge with your transaction reference.')
                : isArabic
                ? 'تم تسجيل بيانات إيصال التحويل ببصمة أمان SHA-256. يظل الطلب معلقاً هنا أمامك تلقائياً لحين تطابق المبلغ ورقم العملية مع الرسالة الواردة على هاتف الدار.'
                : 'Your receipt metadata and SHA-256 fingerprint have been recorded. This order remains safely on hold until it matches our incoming transfer confirmation SMS.'}
            </p>
          </div>

          {/* Order Reference Box */}
          <div className="p-5 rounded-2xl bg-[#FBF6EE] dark:bg-[#14100E] border border-[#B08D57]/30 space-y-2 text-xs">
            <div className="flex items-center justify-between border-b border-[#B08D57]/20 pb-2">
              <span className="text-[#8C6E3D] dark:text-[#DFCA9B]">
                {isArabic ? 'رقم الطلب' : 'Order Reference'}
              </span>
              <span dir="ltr" className="font-mono font-bold text-sm text-[#14110F] dark:text-[#FBF6EE]">
                {orderNumber}
              </span>
            </div>
            <div className="flex items-center justify-between border-b border-[#B08D57]/20 pb-2">
              <span className="text-[#8C6E3D] dark:text-[#DFCA9B]">
                {isArabic ? 'وسيلة الدفع' : 'Payment Channel'}
              </span>
              <span className="font-semibold">{state?.paymentMethod || '—'}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[#8C6E3D] dark:text-[#DFCA9B]">
                {isArabic ? 'المبلغ المطلوب' : 'Total Amount'}
              </span>
              <span className="font-mono font-bold text-[#6B0F26] dark:text-[#DFCA9B]">
                {state?.total ? `${state.total.toLocaleString()} EGP` : '—'}
              </span>
            </div>
          </div>

          {!isVerified && !isRejected && (
            <div className="flex items-center justify-center gap-2 text-[11px] text-[#8C6E3D] dark:text-[#DFCA9B]/75">
              <RefreshCw size={12} className="animate-spin" />
              <span>
                {isArabic
                  ? `تحديث تلقائي كل ٤ ثوانٍ${lastChecked ? ` · آخر فحص: ${lastChecked}` : ''}`
                  : `Auto-checking every 4 seconds${lastChecked ? ` · Last check: ${lastChecked}` : ''}`}
              </span>
            </div>
          )}

          {/* Action Buttons */}
          <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
            {isVerified ? (
              <button
                type="button"
                onClick={() =>
                  router.push(
                    isArabic
                      ? `/ar/orders/success?number=${orderNumber}`
                      : `/orders/success?number=${orderNumber}`
                  )
                }
                className="w-full sm:w-auto px-8 py-3.5 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white font-display text-xs uppercase tracking-widest flex items-center justify-center gap-2 transition-colors shadow-lg cursor-pointer"
              >
                <span>{isArabic ? 'عرض تأكيد الطلب ومتابعة الشحن' : 'View Confirmation & Tracking'}</span>
                <ArrowRight size={14} className={isArabic ? 'rotate-180' : ''} />
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setChecking(true);
                    fetchStatus();
                  }}
                  disabled={checking}
                  className="w-full sm:w-auto px-6 py-3 rounded-full bg-[#14110F] dark:bg-[#6B0F26] hover:bg-[#6B0F26] dark:hover:bg-[#8B1835] text-[#FBF6EE] font-display text-xs uppercase tracking-widest flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <RefreshCw size={13} className={checking ? 'animate-spin' : ''} />
                  <span>{isArabic ? 'تحقق من الحالة الآن' : 'Refresh Status'}</span>
                </button>

                <a
                  href={`https://wa.me/201210593766?text=${encodeURIComponent(
                    `مرحباً دار لوفينوس، أتابع حالة تأكيد التحويل للطلب رقم ${orderNumber}`
                  )}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full sm:w-auto px-6 py-3 rounded-full border border-[#B08D57]/40 text-xs font-display uppercase tracking-wider text-[#6B0F26] dark:text-[#DFCA9B] hover:bg-[#B08D57]/10 flex items-center justify-center gap-2 transition-colors"
                >
                  <MessageCircle size={14} />
                  <span>{isArabic ? 'تواصل واتساب للتسريع' : 'WhatsApp Concierge'}</span>
                </a>
              </>
            )}
          </div>

          <div className="pt-2 flex items-center justify-center gap-2 text-[11px] text-[#3A332D]/60 dark:text-[#DFCA9B]/60">
            <ShieldCheck size={14} className="text-[#B08D57]" />
            <Link href={isArabic ? '/ar/shop' : '/shop'} className="hover:underline">
              {isArabic ? 'العودة لتصفح المتجر' : 'Return to Shop'}
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
