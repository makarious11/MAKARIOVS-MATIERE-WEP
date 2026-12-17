'use client';

import React, { use, useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useLocale } from 'next-intl';
import { motion } from 'framer-motion';
import { CheckCircle2, ArrowRight, Package, Mail, Gift, Copy, Check, Share2, MessageCircle } from 'lucide-react';
import { WaxSeal } from '@/components/ui/WaxSeal';
import { BotanicalPattern } from '@/components/ui/BotanicalPattern';
import { WHATSAPP_NUMBER } from '@/lib/constants';

interface SuccessPageProps {
  searchParams: Promise<{ number?: string }>;
}

export default function OrderSuccessPage({ searchParams }: SuccessPageProps) {
  const resolvedParams = use(searchParams);
  const orderNumber = resolvedParams?.number || 'LV-849201';
  const pathname = usePathname();
  const locale = useLocale();
  const isArabic = locale === 'ar' || Boolean(pathname?.startsWith('/ar'));
  const [referralCode, setReferralCode] = useState<string | null>(null);
  const [copiedRef, setCopiedRef] = useState(false);

  useEffect(() => {
    if (!orderNumber || orderNumber === 'LV-849201') return;
    let active = true;
    fetch('/api/v1/referrals', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ orderNumber }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (active && data?.code) setReferralCode(String(data.code));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [orderNumber]);

  const handleCopyReferral = () => {
    if (!referralCode || typeof navigator === 'undefined') return;
    navigator.clipboard?.writeText(referralCode).catch(() => {});
    setCopiedRef(true);
    setTimeout(() => setCopiedRef(false), 2500);
  };

  const shareOrigin = typeof window !== 'undefined' ? window.location.origin : 'https://lvenus.com';
  const whatsappShareUrl = referralCode
    ? `https://wa.me/?text=${encodeURIComponent(
        isArabic
          ? `جربت لافينوس (L’VENUS) وعجبني جداً ✨ استخدمي كود الخصم بتاعي ${referralCode} هيديكي خصم 10% على طلبك من هنا: ${shareOrigin}/ar/lip-gloss`
          : `I just ordered from L’VENUS ✨ Use my personal code ${referralCode} for 10% off your order: ${shareOrigin}/lip-gloss`
      )}`
    : '';

  // Subtle petal confetti
  const petals = Array.from({ length: 14 }).map((_, i) => ({
    id: i,
    x: (i * 7 + 4) % 96,
    delay: i * 0.22,
    duration: 5 + (i % 4),
    size: 5 + (i % 4),
  }));

  return (
    <div
      dir={isArabic ? 'rtl' : 'ltr'}
      className="relative min-h-screen bg-[#FBF6EE] dark:bg-[#17040A] text-[#14110F] dark:text-[#FBF6EE] pt-36 pb-28 flex flex-col items-center justify-center overflow-hidden transition-colors duration-300"
    >
      <BotanicalPattern opacity={0.05} />

      {/* Floating Petal Confetti */}
      <div className="absolute inset-0 pointer-events-none overflow-hidden -z-5">
        {petals.map((p) => (
          <motion.div
            key={p.id}
            initial={{ y: '-10vh', opacity: 0, rotate: 0 }}
            animate={{
              y: '110vh',
              opacity: [0, 0.65, 0],
              x: [`${p.x}vw`, `${p.x + (p.id % 2 === 0 ? 4 : -4)}vw`],
              rotate: [0, 360],
            }}
            transition={{
              duration: p.duration,
              delay: p.delay,
              repeat: Infinity,
              ease: 'linear',
            }}
            style={{ width: p.size, height: p.size }}
            className="absolute rounded-full bg-[#6B0F26]/30 blur-[0.5px]"
          />
        ))}
      </div>

      <div className="relative z-10 max-w-xl mx-auto px-4 text-center space-y-8">
        <div className="flex justify-center">
          <WaxSeal size={100} animateStamp />
        </div>

        <div className="space-y-3">
          <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-[#B08D57]/15 border border-[#B08D57]/30 text-xs font-display uppercase tracking-widest text-[#8C6E3D] dark:text-[#DFCA9B]">
            <CheckCircle2 size={14} className="text-[#6B0F26] dark:text-[#B08D57]" />
            <span>
              {isArabic
                ? 'تم تأكيد وختم الطلب — لافينوس'
                : 'Order Sealed & Confirmed — L’VENUS'}
            </span>
          </div>

          <h1
            className="font-display text-3xl sm:text-5xl uppercase tracking-widest text-[#14110F] dark:text-[#FBF6EE]"
            style={{
              fontFamily: isArabic
                ? "'Noto Naskh Arabic', 'Cairo', serif"
                : undefined,
            }}
          >
            {isArabic ? 'شكراً لتشريفك لدار لافينوس' : 'Merci, Noble Patron'}
          </h1>

          <p
            className="font-script text-2xl text-[#6B0F26] dark:text-[#DFCA9B] italic"
            style={{ fontFamily: isArabic ? "'Amiri', serif" : undefined }}
          >
            {isArabic
              ? 'طلبك بيتجهّز دلوقتي بكل اهتمام'
              : 'Your order is being prepared in our atelier'}
          </p>

          <p className="font-body text-xs sm:text-sm text-[#3A332D]/75 dark:text-[#DFCA9B]/80 max-w-md mx-auto leading-relaxed pt-2">
            {isArabic
              ? 'يتم فحص كل قطعة وتغليفها بعناية فائقة داخل صناديقنا الفاخرة وختمها بالشمع العنابي الطبيعي قبل الشحن.'
              : 'Each creation is inspected, presented in our signature packaging, and hand-sealed with natural burgundy wax before departure.'}
          </p>
        </div>

        <div className="p-6 rounded-3xl bg-[#F2E6D5] dark:bg-[#260711] border border-[#B08D57]/40 shadow-md space-y-4">
          <div className="space-y-1">
            <span className="font-display text-[11px] uppercase tracking-widest text-[#3A332D]/70 dark:text-[#DFCA9B]/70 block">
              {isArabic ? 'الرقم المرجعي الرسمي للطلب' : 'Official Order Reference'}
            </span>
            <span
              dir="ltr"
              className="ltr-isolate font-display text-2xl sm:text-3xl font-bold tracking-widest text-[#14110F] dark:text-[#FBF6EE]"
            >
              {orderNumber}
            </span>
          </div>

          <div className="pt-3 border-t border-[#B08D57]/30 flex flex-col sm:flex-row items-center justify-between text-xs font-body text-[#3A332D]/80 dark:text-[#DFCA9B]/80 gap-3">
            <div className="flex items-center gap-2">
              <Mail size={15} className="text-[#8C6E3D] dark:text-[#B08D57]" />
              <span>
                {isArabic
                  ? 'تم إرسال إشعار تأكيد الطلب'
                  : 'A confirmation dispatch has been sent'}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <Package size={15} className="text-[#8C6E3D] dark:text-[#B08D57]" />
              <span>
                {isArabic
                  ? 'مدة التوصيل: ١–٣ أيام عمل'
                  : 'ETA: 1–3 business days'}
              </span>
            </div>
          </div>
        </div>

        {referralCode && (
          <div className="p-5 rounded-3xl bg-gradient-to-br from-[#6B0F26]/10 via-[#F2E6D5] to-[#B08D57]/15 dark:from-[#6B0F26]/25 dark:via-[#260711] dark:to-[#1C1613] border border-[#B08D57]/50 shadow-md space-y-3">
            <div className="inline-flex items-center gap-2 text-xs font-display uppercase tracking-widest text-[#6B0F26] dark:text-[#DFCA9B]">
              <Gift size={15} />
              <span>
                {isArabic ? 'هدية لصحابك — كود إحالة خاص بك (خصم 10%)' : 'Gift Your Friends — Personal 10% Referral Code'}
              </span>
            </div>
            <p className="text-xs text-[#3A332D]/80 dark:text-[#DFCA9B]/80 leading-relaxed">
              {isArabic
                ? 'شاركي الكود ده مع صحابك، كل واحدة تستخدمه هتحصل على خصم 10% فوري على طلبها (صالح حتى 5 طلبات).'
                : 'Share this personal code with friends — they get an instant 10% discount on their order (up to 5 uses).'}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
              <span
                dir="ltr"
                className="ltr-isolate px-4 py-2 rounded-full bg-[#14110F] text-[#DFCA9B] font-mono text-sm tracking-widest border border-[#B08D57]/60"
              >
                {referralCode}
              </span>
              <button
                type="button"
                onClick={handleCopyReferral}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full border border-[#B08D57]/60 text-xs font-display uppercase tracking-wider text-[#14110F] dark:text-[#FBF6EE] hover:bg-[#B08D57]/15 transition-colors cursor-pointer"
              >
                {copiedRef ? <Check size={14} /> : <Copy size={14} />}
                <span>{copiedRef ? (isArabic ? 'تم النسخ' : 'Copied') : isArabic ? 'نسخ الكود' : 'Copy'}</span>
              </button>
              <a
                href={whatsappShareUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#25D366] hover:bg-[#1FB858] text-white text-xs font-display uppercase tracking-wider transition-colors"
              >
                <Share2 size={14} />
                <span>{isArabic ? 'مشاركة واتساب' : 'Share on WhatsApp'}</span>
              </a>
            </div>
          </div>
        )}

        <div className="flex flex-col sm:flex-row flex-wrap items-center justify-center gap-3 pt-4">
          <a
            href={`https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(
              isArabic
                ? `أهلاً لافينوس ✨ بأكّد طلبي رقم ${orderNumber}`
                : `Hello L’VENUS ✨ Confirming my order #${orderNumber}`
            )}`}
            target="_blank"
            rel="noopener noreferrer"
            className="w-full sm:w-auto px-7 py-3.5 rounded-full bg-[#25D366] hover:bg-[#1FB858] text-white font-display text-xs uppercase tracking-widest flex items-center justify-center gap-2 transition-colors shadow-md"
          >
            <MessageCircle size={15} />
            <span>{isArabic ? 'تأكيد الطلب عبر واتساب' : 'Confirm Order on WhatsApp'}</span>
          </a>

          <Link
            href={isArabic ? `/ar/orders/${orderNumber}` : `/orders/${orderNumber}`}
            className="w-full sm:w-auto px-8 py-3.5 rounded-full bg-[#14110F] dark:bg-[#6B0F26] hover:bg-[#6B0F26] dark:hover:bg-[#8B1835] text-[#FBF6EE] font-display text-xs uppercase tracking-widest flex items-center justify-center gap-2 transition-colors shadow-md"
          >
            <span>{isArabic ? 'تتبع مسار الطلب' : 'Track Order Timeline'}</span>
            <ArrowRight size={14} className={isArabic ? 'rotate-180' : ''} />
          </Link>

          <Link
            href={isArabic ? '/ar/shop' : '/shop'}
            className="w-full sm:w-auto px-8 py-3.5 rounded-full border border-[#14110F]/30 dark:border-[#B08D57]/40 hover:border-[#6B0F26] dark:hover:border-[#B08D57] text-[#14110F] dark:text-[#FBF6EE] hover:text-[#6B0F26] dark:hover:text-[#DFCA9B] font-display text-xs uppercase tracking-widest transition-colors"
          >
            {isArabic ? 'العودة إلى المتجر' : 'Return to Collection'}
          </Link>
        </div>
      </div>
    </div>
  );
}
