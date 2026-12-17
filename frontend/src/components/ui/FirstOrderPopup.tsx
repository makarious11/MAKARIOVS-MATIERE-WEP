'use client';

import React, { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { motion, AnimatePresence } from 'framer-motion';
import { X, Gift, Copy, Check, Sparkles } from 'lucide-react';
import { isAdminRoute } from '@/lib/constants';
import { trackCommerceEvent } from '@/lib/analytics';

const STORAGE_KEY = 'lv_welcome_popup_dismissed_at';
const COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

export const FirstOrderPopup: React.FC = () => {
  const pathname = usePathname() || '/';
  const [open, setOpen] = useState(false);
  const [contact, setContact] = useState('');
  const [unlocked, setUnlocked] = useState(false);
  const [copied, setCopied] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const isBlockedRoute =
    isAdminRoute(pathname) || /\/(checkout|cart|orders|account)(\/|$)/.test(pathname);
  const isArabic = pathname.startsWith('/ar');

  useEffect(() => {
    if (isBlockedRoute || typeof window === 'undefined') return;
    try {
      const last = Number(localStorage.getItem(STORAGE_KEY) || 0);
      if (last && Date.now() - last < COOLDOWN_MS) return;
    } catch {}

    const trigger = () => {
      try {
        const last = Number(localStorage.getItem(STORAGE_KEY) || 0);
        if (last && Date.now() - last < COOLDOWN_MS) return;
      } catch {}
      setOpen(true);
    };

    const timer = window.setTimeout(trigger, 28000);
    const onMouseLeave = (e: MouseEvent) => {
      if (e.clientY <= 4) trigger();
    };
    document.addEventListener('mouseleave', onMouseLeave);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('mouseleave', onMouseLeave);
    };
  }, [isBlockedRoute]);

  const dismiss = () => {
    setOpen(false);
    try {
      localStorage.setItem(STORAGE_KEY, String(Date.now()));
    } catch {}
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const val = contact.trim();
    if (!val || submitting) return;
    setSubmitting(true);
    try {
      if (val.includes('@')) {
        await fetch('/api/v1/newsletter', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: val }),
        });
      } else {
        await fetch('/api/v1/waitlist', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            product_slug: 'lip-gloss-trio',
            product_name: 'VIP Welcome 10% Offer',
            variant_size: 0,
            client_name: 'VIP Visitor',
            client_contact: val,
          }),
        });
      }
      trackCommerceEvent('Lead', { content_name: 'Welcome 10% Popup' });
    } catch {}
    setSubmitting(false);
    setUnlocked(true);
    try {
      localStorage.setItem(STORAGE_KEY, String(Date.now()));
    } catch {}
  };

  const copyCode = () => {
    navigator.clipboard?.writeText('LVENUS10').catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  if (isBlockedRoute) return null;

  return (
    <AnimatePresence>
      {open && (
        <div
          dir={isArabic ? 'rtl' : 'ltr'}
          className="fixed inset-0 z-[85] flex items-center justify-center p-4"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={dismiss}
            className="fixed inset-0 bg-[#0D0A08]/75 backdrop-blur-sm"
          />

          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 16 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.94, y: 16 }}
            className="relative z-10 w-full max-w-md rounded-3xl bg-[#FBF6EE] dark:bg-[#14100E] border border-[#B08D57]/50 p-6 sm:p-8 shadow-2xl text-center space-y-4"
          >
            <button
              type="button"
              onClick={dismiss}
              aria-label={isArabic ? 'إغلاق' : 'Close'}
              className="absolute top-4 end-4 w-9 h-9 rounded-full flex items-center justify-center text-[#14110F]/60 dark:text-[#FBF6EE]/60 hover:bg-[#B08D57]/15 cursor-pointer"
            >
              <X size={18} />
            </button>

            <div className="w-12 h-12 mx-auto rounded-full bg-[#6B0F26]/12 dark:bg-[#6B0F26]/30 border border-[#B08D57]/50 flex items-center justify-center text-[#6B0F26] dark:text-[#DFCA9B]">
              <Gift size={22} />
            </div>

            <div className="space-y-1.5">
              <span className="inline-flex items-center gap-1 text-[10px] font-display uppercase tracking-[0.25em] text-[#B08D57]">
                <Sparkles size={11} />
                {isArabic ? 'هدية ترحيب من دار لافينوس' : 'A Private Welcome From L’VENUS'}
              </span>
              <h3 className="font-serif text-2xl sm:text-3xl text-[#14110F] dark:text-[#FBF6EE]">
                {isArabic ? 'احصلي على خصم 10% على أول طلب' : 'Unlock 10% Off Your First Order'}
              </h3>
              <p className="text-xs text-[#3A332D]/80 dark:text-[#DFCA9B]/75 leading-relaxed">
                {isArabic
                  ? 'سجّلي رقم الواتساب أو بريدك الإلكتروني عشان يظهرلك كود الخصم فوراً + عروض الكريسماس الحصرية.'
                  : 'Enter your WhatsApp number or email to reveal your instant 10% code and private seasonal drops.'}
              </p>
            </div>

            {!unlocked ? (
              <form onSubmit={handleSubmit} className="space-y-3 pt-1">
                <input
                  type="text"
                  required
                  value={contact}
                  onChange={(e) => setContact(e.target.value)}
                  placeholder={isArabic ? 'رقم الواتساب (01xxxxxxxxx) أو البريد' : 'WhatsApp (01xxxxxxxxx) or Email'}
                  className="w-full px-4 py-3 rounded-full bg-white/80 dark:bg-black/30 border border-[#B08D57]/40 text-xs text-[#14110F] dark:text-[#FBF6EE] focus:outline-none focus:border-[#6B0F26] dark:focus:border-[#B08D57]"
                />
                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full py-3 rounded-full bg-[#6B0F26] hover:bg-[#8B1835] text-white text-xs font-display uppercase tracking-widest transition-colors cursor-pointer shadow-lg"
                >
                  {submitting
                    ? isArabic ? 'جاري التفعيل...' : 'Unlocking...'
                    : isArabic ? 'أظهري كود الخصم الآن' : 'Reveal My 10% Code'}
                </button>
              </form>
            ) : (
              <div className="space-y-3 pt-2">
                <div className="inline-flex items-center gap-3 px-5 py-2.5 rounded-full bg-[#14110F] text-[#DFCA9B] border border-[#B08D57]/60">
                  <span dir="ltr" className="font-mono text-sm tracking-widest font-bold">
                    LVENUS10
                  </span>
                  <button
                    type="button"
                    onClick={copyCode}
                    className="inline-flex items-center gap-1 text-[11px] text-white/90 hover:text-[#DFCA9B] cursor-pointer"
                  >
                    {copied ? <Check size={14} /> : <Copy size={14} />}
                    <span>{copied ? (isArabic ? 'تم النسخ' : 'Copied') : isArabic ? 'نسخ' : 'Copy'}</span>
                  </button>
                </div>
                <p className="text-[11px] text-[#3A332D]/70 dark:text-[#DFCA9B]/70">
                  {isArabic ? 'استخدميه في السلة عند إتمام الطلب ✨' : 'Apply this code inside your bag at checkout ✨'}
                </p>
              </div>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
