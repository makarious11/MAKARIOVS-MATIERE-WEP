'use client';

import React, { use, useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useLocale } from 'next-intl';
import { motion } from 'framer-motion';
import { CheckCircle2, ArrowRight, Package, Mail, Gift, Copy, Check, Share2, MessageCircle, UserPlus, Lock } from 'lucide-react';
import { WaxSeal } from '@/components/ui/WaxSeal';
import { BotanicalPattern } from '@/components/ui/BotanicalPattern';
import { WHATSAPP_NUMBER } from '@/lib/constants';
import { getCurrentPatron } from '@/lib/patronAuth';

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
  const [guestInfo, setGuestInfo] = useState<{
    name: string;
    phone: string;
    email?: string;
    governorate?: string;
    city?: string;
    address?: string;
  } | null>(null);
  const [hasServerAccount, setHasServerAccount] = useState(false);
  const [accountPin, setAccountPin] = useState('');
  const [creatingAccount, setCreatingAccount] = useState(false);
  const [accountCreated, setAccountCreated] = useState(false);
  const [accountError, setAccountError] = useState('');

  useEffect(() => {
    // Check if patron already has an authenticated server session
    fetch('/api/v1/patrons/auth', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (j?.authenticated) setHasServerAccount(true);
      })
      .catch(() => {});

    try {
      const raw = sessionStorage.getItem('lv_last_order_guest');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed?.phone && parsed?.name) setGuestInfo(parsed);
      } else {
        const localPatron = getCurrentPatron();
        if (localPatron?.phone && localPatron?.name) setGuestInfo(localPatron);
      }
    } catch {}
  }, []);

  const handleQuickCreateAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!guestInfo || creatingAccount) return;
    if (accountPin.trim().length < 6) {
      setAccountError(
        isArabic
          ? 'يرجى اختيار كلمة مرور من 6 أحرف أو أرقام على الأقل'
          : 'Please choose a password/PIN of at least 6 characters'
      );
      return;
    }
    setCreatingAccount(true);
    setAccountError('');
    try {
      const res = await fetch('/api/v1/patrons/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'register',
          name: guestInfo.name,
          phone: guestInfo.phone,
          email: guestInfo.email || '',
          governorate: guestInfo.governorate || 'Cairo',
          city: guestInfo.city || 'Cairo',
          address: guestInfo.address || '',
          pin: accountPin.trim(),
          orderNumber,
        }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success) {
        setAccountCreated(true);
        setHasServerAccount(true);
        try {
          sessionStorage.removeItem('lv_last_order_guest');
        } catch {}
      } else {
        setAccountError(
          isArabic
            ? data?.message_ar || data?.message || 'تعذر إنشاء الحساب، يمكنك تسجيل الدخول من صفحة حسابي.'
            : data?.message || 'Could not create account. You can sign in from My Account.'
        );
      }
    } catch {
      setAccountError(isArabic ? 'حدث خطأ في الاتصال، حاول مرة أخرى.' : 'Network error, please try again.');
    } finally {
      setCreatingAccount(false);
    }
  };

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

        {/* Automatic Post-Order Account Creation Invite so customer can track their order */}
        {!hasServerAccount && !accountCreated && (
          <div className="p-5 sm:p-6 rounded-3xl bg-[#FBF6EE] dark:bg-[#191210] border border-[#B08D57]/45 shadow-md text-start space-y-3">
            <div className="flex items-center gap-2.5 text-[#6B0F26] dark:text-[#DFCA9B]">
              <UserPlus size={18} />
              <h2 className="font-display text-sm sm:text-base uppercase tracking-wider font-semibold">
                {isArabic
                  ? 'اعمل حسابك دلوقتي في خطوة واحدة لمتابعة طلبك!'
                  : 'Create Your Account in 1 Step to Track Your Order!'}
              </h2>
            </div>
            <p className="text-xs text-[#3A332D]/80 dark:text-[#DFCA9B]/80 leading-relaxed">
              {isArabic
                ? 'احتفظ بكل طلباتك، تابع حالة الشحن لحظة بلحظة، واطلب أسرع في المرات الجاية من غير ما تكتب عنوانك تاني.'
                : 'Keep all your orders in one place, track delivery status live, and enjoy faster checkout next time.'}
            </p>

            {guestInfo ? (
              <form onSubmit={handleQuickCreateAccount} className="space-y-3 pt-1">
                <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#8C6E3D] dark:text-[#DFCA9B]">
                  <span className="px-2.5 py-1 rounded-full bg-[#B08D57]/15 border border-[#B08D57]/30">
                    {guestInfo.name}
                  </span>
                  <span dir="ltr" className="px-2.5 py-1 rounded-full bg-[#B08D57]/15 border border-[#B08D57]/30 font-mono">
                    {guestInfo.phone}
                  </span>
                </div>
                <div className="flex flex-col sm:flex-row gap-2.5">
                  <div className="relative flex-1">
                    <Lock size={14} className={`absolute top-1/2 -translate-y-1/2 ${isArabic ? 'right-3.5' : 'left-3.5'} text-[#B08D57]`} />
                    <input
                      type="password"
                      required
                      minLength={6}
                      value={accountPin}
                      onChange={(e) => setAccountPin(e.target.value)}
                      placeholder={isArabic ? 'اختار كلمة سر (6 حروف أو أرقام على الأقل)' : 'Choose a password (min 6 chars)'}
                      className={`w-full py-2.5 ${isArabic ? 'pr-9 pl-3' : 'pl-9 pr-3'} rounded-full bg-white dark:bg-[#0D0A08] border border-[#B08D57]/40 text-xs text-[#14110F] dark:text-[#FBF6EE] focus:outline-none focus:border-[#6B0F26] dark:focus:border-[#B08D57]`}
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={creatingAccount}
                    className="px-6 py-2.5 rounded-full bg-[#6B0F26] hover:bg-[#8B1835] text-white text-xs font-display uppercase tracking-wider transition-colors cursor-pointer disabled:opacity-60 shrink-0 shadow-md"
                  >
                    {creatingAccount
                      ? isArabic ? 'جاري الإنشاء...' : 'Creating...'
                      : isArabic ? 'إنشاء حسابي الآن' : 'Create My Account'}
                  </button>
                </div>
                {accountError && <p className="text-[11px] text-red-500">{accountError}</p>}
              </form>
            ) : (
              <Link
                href={isArabic ? '/ar/account' : '/account'}
                className="inline-flex items-center gap-2 px-6 py-2.5 rounded-full bg-[#6B0F26] hover:bg-[#8B1835] text-white text-xs font-display uppercase tracking-wider transition-colors shadow-md"
              >
                <UserPlus size={14} />
                <span>{isArabic ? 'إنشاء حساب لمتابعة طلبك' : 'Create Account to Track Order'}</span>
              </Link>
            )}
          </div>
        )}

        {accountCreated && (
          <div className="p-4 rounded-2xl bg-emerald-600/15 border border-emerald-500/40 text-xs text-emerald-800 dark:text-emerald-300 flex flex-col sm:flex-row items-center justify-between gap-3">
            <span className="flex items-center gap-2 font-medium">
              <CheckCircle2 size={16} />
              {isArabic
                ? 'تم إنشاء حسابك وربط طلبك بنجاح! يمكنك متابعته في أي وقت.'
                : 'Your account is active and linked to your order!'}
            </span>
            <Link
              href={isArabic ? '/ar/account' : '/account'}
              className="px-4 py-1.5 rounded-full bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-display uppercase tracking-wider shrink-0"
            >
              {isArabic ? 'الذهاب لحسابي' : 'Go to My Account'}
            </Link>
          </div>
        )}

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
