'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Sparkles,
  X,
  Send,
  Compass,
  Clock,
  AlertCircle,
  HelpCircle,
  MessageSquareHeart,
  ExternalLink,
} from 'lucide-react';
import { isAdminRoute } from '@/lib/constants';
import { useCartStore } from '@/store/cartStore';
import type { UxSignalDetail } from '@/components/sentinel/SystemSentinelProvider';

type NudgeKind = 'rapid_navigation' | 'slow_response' | 'long_dwell' | 'error_faced';

interface ProactiveNudge {
  kind: NudgeKind;
  title: string;
  body: string;
  ctaLabel: string;
  presetQuestion?: string;
}

interface ChatMessage {
  id: string;
  role: 'assistant' | 'user';
  text: string;
  links?: Array<{ label: string; href: string }>;
}

const COOLDOWN_KEY = 'lv_ux_concierge_cooldown_until';
const DISMISS_COOLDOWN_MS = 10 * 60 * 1000; // 10 min quiet period after dismiss
const NUDGE_MIN_GAP_MS = 90 * 1000; // 90s between proactive nudges
const MAX_PROACTIVE_PER_SESSION = 3;

function buildAssistantReply(query: string, isArabic: boolean, pathname: string): ChatMessage {
  const q = query.toLowerCase();
  const prefix = isArabic ? '/ar' : '';

  if (/شحن|توصيل|محافظ|سعر الشحن|ship|deliver|fee|cairo|alex|giza/i.test(q)) {
    return {
      id: `a_${Date.now()}`,
      role: 'assistant',
      text: isArabic
        ? 'الشحن متاح لكل محافظات مصر: القاهرة والجيزة (65 ج.م خلال 1–2 يوم عمل)، الإسكندرية والدلتا (85 ج.م خلال 2–3 أيام)، الصعيد والبحر الأحمر (100–125 ج.م).'
        : 'We ship across Egypt: Cairo & Giza (65 EGP, 1–2 business days), Alexandria & Delta (85 EGP, 2–3 days), Upper Egypt & Red Sea (100–125 EGP).',
      links: [{ label: isArabic ? 'إتمام الطلب' : 'Go to Checkout', href: `${prefix}/checkout` }],
    };
  }

  if (/دفع|انستا|فودافون|فيزا|كاش|ميزة|pay|instapay|vodafone|card|cod|paymob/i.test(q)) {
    return {
      id: `a_${Date.now()}`,
      role: 'assistant',
      text: isArabic
        ? 'تتوفر 4 طرق دفع مؤمنة: الدفع عند الاستلام (COD)، انستاباي (InstaPay)، فودافون كاش والمحافظ، وبطاقات فيزا/ماستركارد/ميزة عبر Paymob 3D-Secure. عند التحويل تظهر لك بيانات صاحب الحساب خطوة بخطوة قبل الإرسال.'
        : 'We support 4 secure options: Cash on Delivery (COD), InstaPay, Vodafone Cash / Mobile Wallets, and Visa/Mastercard/Meeza via Paymob 3D-Secure. Verified account holder details appear step-by-step before you transfer.',
      links: [{ label: isArabic ? 'مراجعة السلة والدفع' : 'Cart & Checkout', href: `${prefix}/checkout` }],
    };
  }

  if (/تتبع|طلب|اوردر|أوردر|track|order|status/i.test(q)) {
    return {
      id: `a_${Date.now()}`,
      role: 'assistant',
      text: isArabic
        ? 'يمكنك متابعة حالة طلبك لحظياً برقم الطلب ورقم الموبايل من صفحة التتبع، أو إخباري إذا واجهتك أي مشكلة في الطلب.'
        : 'You can track your order status live using your order number and mobile number on our tracking page.',
      links: [{ label: isArabic ? 'تتبع طلبي الآن' : 'Track My Order', href: `${prefix}/track` }],
    };
  }

  if (/ترشيح|رشح|عطر|برفان|محتار|جلوس|ليب|هدية|recommend|perfume|scent|gift|gloss|best/i.test(q)) {
    return {
      id: `a_${Date.now()}`,
      role: 'assistant',
      text: isArabic
        ? 'لإختيار سريع ومضمون: استكشف الأكثر مبيعاً في المتجر، أو جرب اختبار العطور (Scent Finder) ليختار لك الأنسب لذوقك في أقل من دقيقة، أو تصفح مجموعة Lip Gloss.'
        : 'For a tailored pick: explore our Shop Best Sellers, take the 1-minute Scent Finder Quiz, or browse the Lip Gloss collection.',
      links: [
        { label: isArabic ? 'المتجر والأكثر مبيعاً' : 'Browse Shop', href: `${prefix}/shop` },
        { label: isArabic ? 'اختبار العطر المناسب' : 'Scent Quiz', href: `${prefix}/quiz` },
        { label: isArabic ? 'مجموعة Lip Gloss' : 'Lip Gloss', href: `${prefix}/lip-gloss` },
      ],
    };
  }

  if (/مشكلة|خطأ|بطيء|واقف|error|stuck|fail|help/i.test(q)) {
    return {
      id: `a_${Date.now()}`,
      role: 'assistant',
      text: isArabic
        ? 'نعتذر لك عن أي عارض. يمكنك تحديث الصفحة أو تجربة الخطوة مرة أخرى، وإذا كان الخطأ في الدفع أو عنوان التوصيل تأكد من مطابقة المحافظة ورقم الموبايل أو تواصل معنا فوراً.'
        : 'Sorry for the hiccup! Refreshing once or double-checking phone/governorate fields usually clears it. You can also reach our VIP support anytime.',
      links: [
        { label: isArabic ? 'تواصل معنا' : 'Contact Us', href: `${prefix}/contact` },
        { label: isArabic ? 'واتساب خدمة العملاء' : 'WhatsApp VIP', href: 'https://wa.me/201030141437' },
      ],
    };
  }

  const contextTip = pathname.includes('/checkout')
    ? isArabic
      ? 'أنت الآن في صفحة إتمام الطلب — اسألني عن الشحن، انستاباي، فودافون كاش أو الكوبونات.'
      : 'You are on Checkout — ask me about shipping fees, InstaPay, Vodafone Cash, or coupons.'
    : isArabic
    ? 'يسعدني مساعدتك! يمكنك سؤالي عن ترشيح العطور، أسعار الشحن للمحافظات، طرق الدفع، أو تتبع طلبك.'
    : 'Happy to help! Ask me about fragrance picks, governorate shipping, payment options, or order tracking.';

  return {
    id: `a_${Date.now()}`,
    role: 'assistant',
    text: contextTip,
    links: [{ label: isArabic ? 'تصفح المتجر' : 'Explore Shop', href: `${prefix}/shop` }],
  };
}

export const SmartUxConcierge: React.FC = () => {
  const pathname = usePathname() || '/';
  const isArabic = pathname.startsWith('/ar');
  const onAdmin = isAdminRoute(pathname);
  const { items: cartItems, subtotal: cartSubtotal } = useCartStore();

  const [isOpen, setIsOpen] = useState(false);
  const [nudge, setNudge] = useState<ProactiveNudge | null>(null);
  const [input, setInput] = useState('');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [isThinking, setIsThinking] = useState(false);

  const navHistoryRef = useRef<Array<{ path: string; ts: number }>>([]);
  const lastProactiveAtRef = useRef<number>(0);
  const proactiveCountRef = useRef<number>(0);

  const isInCooldown = (): boolean => {
    if (typeof window === 'undefined') return true;
    if (proactiveCountRef.current >= MAX_PROACTIVE_PER_SESSION) return true;
    const now = Date.now();
    if (now - lastProactiveAtRef.current < NUDGE_MIN_GAP_MS) return true;
    const until = Number(localStorage.getItem(COOLDOWN_KEY) || 0);
    return now < until;
  };

  const triggerNudge = (candidate: ProactiveNudge, bypassGapForError = false) => {
    if (onAdmin || isOpen) return;
    const now = Date.now();
    const until = typeof window !== 'undefined' ? Number(localStorage.getItem(COOLDOWN_KEY) || 0) : 0;
    if (now < until) return;

    if (!bypassGapForError && isInCooldown()) return;
    if (bypassGapForError && proactiveCountRef.current >= MAX_PROACTIVE_PER_SESSION + 1) return;

    lastProactiveAtRef.current = now;
    proactiveCountRef.current += 1;
    setNudge(candidate);
  };

  const dismissNudgeWithCooldown = () => {
    setNudge(null);
    try {
      localStorage.setItem(COOLDOWN_KEY, String(Date.now() + DISMISS_COOLDOWN_MS));
    } catch {}
  };

  // 1. Detect rapid back-and-forth navigation across pages
  useEffect(() => {
    if (onAdmin) return;
    const now = Date.now();
    const hist = navHistoryRef.current.filter((h) => now - h.ts <= 35_000);
    hist.push({ path: pathname, ts: now });
    navHistoryRef.current = hist;

    const hasBounceBack =
      hist.length >= 3 &&
      hist[hist.length - 1].path === hist[hist.length - 3].path &&
      hist[hist.length - 1].path !== hist[hist.length - 2].path;

    if (hist.length >= 4 || hasBounceBack) {
      triggerNudge({
        kind: 'rapid_navigation',
        title: isArabic ? 'مساعدة سريعة في الاختيار' : 'Quick Discovery Help',
        body: isArabic
          ? 'لاحظت تنقلك بين الصفحات — هل تبحث عن منتج محدد أو تحتاج ترشيح سريع يناسب ذوقك؟'
          : 'Browsing across sections? Looking for something specific or want a quick recommendation?',
        ctaLabel: isArabic ? 'رشّح لي سريعاً' : 'Recommend for me',
        presetQuestion: isArabic ? 'رشح لي عطر أو منتج مناسب' : 'Recommend a scent or product',
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname, onAdmin]);

  // 2. Detect long dwell / hesitation on conversion pages (checkout, cart, product, shop)
  useEffect(() => {
    if (onAdmin) return;
    const isKeyPage =
      pathname.includes('/checkout') ||
      pathname.includes('/cart') ||
      pathname.includes('/product/') ||
      pathname.includes('/shop') ||
      pathname.includes('/lip-gloss');
    if (!isKeyPage) return;

    const dwellMs = pathname.includes('/checkout') || pathname.includes('/cart') ? 28_000 : 35_000;
    const timer = window.setTimeout(() => {
      const onCheckout = pathname.includes('/checkout') || pathname.includes('/cart');
      triggerNudge({
        kind: 'long_dwell',
        title: onCheckout
          ? isArabic ? 'تحتاج مساعدة قبل إتمام الطلب؟' : 'Need help completing your order?'
          : isArabic ? 'محتار في الاختيار؟' : 'Need help deciding?',
        body: onCheckout
          ? isArabic
            ? 'أقدر أجاوبك فوراً عن رسوم الشحن أو خطوات الدفع عبر انستاباي وفودافون كاش.'
            : 'I can quickly answer questions on shipping times, InstaPay, Vodafone Cash, or COD.'
          : isArabic
          ? 'أستطيع تلخيص أبرز المكونات، الثبات، أو ترشيح الأنسب لك في ثوانٍ.'
          : 'I can share quick tips on notes, longevity, or our best sellers.',
        ctaLabel: isArabic ? 'اسأل المساعد الآن' : 'Ask Quick Question',
        presetQuestion: onCheckout
          ? isArabic ? 'ما هي طرق الدفع ورسوم الشحن؟' : 'What are payment and shipping details?'
          : isArabic ? 'رشح لي الأكثر مبيعاً' : 'Recommend best sellers',
      });
    }, dwellMs);

    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname, onAdmin]);

  // 3. Listen for real-time slow loading & error events from SystemSentinelProvider
  useEffect(() => {
    if (onAdmin || typeof window === 'undefined') return;

    const onUxSignal = (ev: Event) => {
      const detail = (ev as CustomEvent<UxSignalDetail>).detail;
      if (!detail) return;

      if (detail.type === 'slow_response') {
        triggerNudge({
          kind: 'slow_response',
          title: isArabic ? 'لحظات قليلة...' : 'One moment...',
          body: isArabic
            ? 'الطلب أو الصفحة تستغرق وقتاً إضافياً للفتح. نجهز البيانات لك الآن، ويمكنك الاستفسار هنا أثناء الانتظار.'
            : 'This request is taking a little longer than usual. Everything is loading safely—feel free to ask here meanwhile.',
          ctaLabel: isArabic ? 'استعرض المتجر أو اسأل' : 'Quick Help',
        });
      } else if (detail.type === 'load_settled') {
        setNudge((curr) => (curr?.kind === 'slow_response' ? null : curr));
      } else if (detail.type === 'error_faced') {
        triggerNudge(
          {
            kind: 'error_faced',
            title: isArabic ? 'عذراً، حدث تعثّر بسيط' : 'Sorry, something hit a snag',
            body: isArabic
              ? 'واجهت هذه الخطوة خطأ مؤقتاً. تأكد من صحة البيانات المدخلة أو أعد المحاولة بعد لحظات، أو افتح المساعد لبدائل سريعة.'
              : 'That action ran into a brief issue. Please check your form details or try again—or open help for quick alternatives.',
            ctaLabel: isArabic ? 'اعرض الحل البديل' : 'See Quick Fix',
            presetQuestion: isArabic ? 'واجهت مشكلة في الخطوة الحالية' : 'I hit an error on this step',
          },
          true
        );
      }
    };

    window.addEventListener('lv:ux-signal', onUxSignal);
    return () => window.removeEventListener('lv:ux-signal', onUxSignal);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onAdmin, isArabic, isOpen]);

  // Initialize greeting when chat opens
  useEffect(() => {
    if (isOpen && messages.length === 0) {
      setMessages([buildAssistantReply('', isArabic, pathname)]);
    }
  }, [isOpen, messages.length, isArabic, pathname]);

  if (onAdmin) return null;

  const sendQueryToAi = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || isThinking) return;

    const userMsg: ChatMessage = { id: `u_${Date.now()}`, role: 'user', text: trimmed };
    const historyPayload = messages.slice(-6).map((m) => ({ role: m.role, text: m.text }));
    setMessages((prev) => [...prev, userMsg]);
    setIsThinking(true);

    try {
      const res = await fetch('/api/v1/concierge/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: trimmed,
          isArabic,
          route: pathname,
          history: historyPayload,
          cartSummary: {
            itemsCount: cartItems.reduce((s, i) => s + i.quantity, 0),
            subtotal: cartSubtotal,
            items: cartItems.slice(0, 5).map((i) => ({
              name: isArabic ? i.product.name_ar : i.product.name_en,
              sizeMl: i.variant.size_ml,
              qty: i.quantity,
            })),
          },
        }),
      });
      const json = await res.json().catch(() => null);
      if (res.ok && json?.data?.reply) {
        setMessages((prev) => [
          ...prev,
          {
            id: `a_${Date.now()}`,
            role: 'assistant',
            text: json.data.reply,
            links: Array.isArray(json.data.links) ? json.data.links : undefined,
          },
        ]);
      } else {
        setMessages((prev) => [...prev, buildAssistantReply(trimmed, isArabic, pathname)]);
      }
    } catch {
      setMessages((prev) => [...prev, buildAssistantReply(trimmed, isArabic, pathname)]);
    } finally {
      setIsThinking(false);
    }
  };

  const openChatWithPreset = (preset?: string) => {
    setNudge(null);
    setIsOpen(true);
    if (preset) {
      void sendQueryToAi(preset);
    }
  };

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || isThinking) return;
    setInput('');
    void sendQueryToAi(trimmed);
  };

  const quickChips = isArabic
    ? ['رشح لي عطر', 'أسعار الشحن', 'طرق الدفع', 'تتبع طلبي']
    : ['Recommend', 'Shipping fees', 'Payment methods', 'Track order'];

  const NudgeIcon =
    nudge?.kind === 'error_faced'
      ? AlertCircle
      : nudge?.kind === 'slow_response'
      ? Clock
      : nudge?.kind === 'rapid_navigation'
      ? Compass
      : HelpCircle;

  return (
    <aside
      aria-label={isArabic ? 'مساعد التسوق الذكي' : 'Smart Shopping Concierge'}
      className="fixed bottom-24 right-4 lg:bottom-6 lg:right-7 z-[45] flex flex-col items-end gap-2.5"
    >
      {/* Calm Compact Proactive Nudge Bubble (Never covers main content) */}
      <AnimatePresence>
        {!isOpen && nudge && (
          <motion.div
            initial={{ opacity: 0, y: 10, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.96 }}
            transition={{ duration: 0.22 }}
            className="w-[290px] sm:w-[320px] p-3.5 rounded-2xl shadow-2xl border border-[#B08D57]/55 bg-[#FBF6EE]/95 dark:bg-[#14100E]/95 backdrop-blur-md text-[#14110F] dark:text-[#FBF6EE] space-y-2.5"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2">
                <NudgeIcon
                  size={15}
                  className={
                    nudge.kind === 'error_faced'
                      ? 'text-red-600 dark:text-red-400 shrink-0'
                      : 'text-[#6B0F26] dark:text-[#DFCA9B] shrink-0'
                  }
                />
                <span className="text-xs font-semibold">{nudge.title}</span>
              </div>
              <button
                type="button"
                onClick={dismissNudgeWithCooldown}
                aria-label={isArabic ? 'إغلاق التنبيه' : 'Dismiss'}
                className="p-1 rounded-full hover:bg-[#B08D57]/15 text-[#8C6E3D] dark:text-[#DFCA9B] cursor-pointer"
              >
                <X size={13} />
              </button>
            </div>

            <p className="text-[11px] leading-relaxed text-[#3A332D]/85 dark:text-[#DFCA9B]/85">
              {nudge.body}
            </p>

            <div className="flex items-center justify-between gap-2 pt-0.5">
              <button
                type="button"
                onClick={() => openChatWithPreset(nudge.presetQuestion)}
                className="px-3 py-1.5 rounded-full bg-[#6B0F26] hover:bg-[#500A1B] text-white text-[11px] font-medium cursor-pointer transition-colors"
              >
                {nudge.ctaLabel}
              </button>
              <button
                type="button"
                onClick={dismissNudgeWithCooldown}
                className="text-[10px] text-[#8C6E3D] dark:text-[#DFCA9B]/70 hover:underline cursor-pointer"
              >
                {isArabic ? 'لاحقاً' : 'Not now'}
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Compact Mini-Chat Drawer */}
      <AnimatePresence>
        {isOpen && (
          <motion.div
            initial={{ opacity: 0, y: 12, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.96 }}
            transition={{ duration: 0.2 }}
            className="w-[310px] sm:w-[350px] rounded-3xl shadow-2xl border border-[#B08D57]/55 bg-[#FBF6EE] dark:bg-[#14100E] overflow-hidden flex flex-col"
          >
            {/* Header */}
            <div className="px-4 py-3 bg-[#260711] text-[#FBF6EE] flex items-center justify-between border-b border-[#B08D57]/30">
              <div className="flex items-center gap-2">
                <Sparkles size={15} className="text-[#DFCA9B]" />
                <div>
                  <span className="text-xs font-display tracking-wider uppercase block">
                    {isArabic ? 'مساعد لافينوس الذكي' : 'L’VENUS Assistant'}
                  </span>
                  <span className="text-[10px] text-[#DFCA9B]/80 block">
                    {isArabic ? 'إرشاد فوري وخفيف' : 'Quick Concierge Help'}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsOpen(false);
                  dismissNudgeWithCooldown();
                }}
                aria-label={isArabic ? 'إغلاق المساعد' : 'Close assistant'}
                className="p-1.5 rounded-full hover:bg-white/10 text-[#DFCA9B] cursor-pointer"
              >
                <X size={15} />
              </button>
            </div>

            {/* Messages */}
            <div className="p-3.5 space-y-2.5 max-h-60 overflow-y-auto text-xs">
              {messages.map((m) => (
                <div
                  key={m.id}
                  className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-[88%] px-3 py-2 rounded-2xl leading-relaxed ${
                      m.role === 'user'
                        ? 'bg-[#6B0F26] text-white'
                        : 'bg-[#F2E6D5]/75 dark:bg-[#1C1613] text-[#14110F] dark:text-[#FBF6EE] border border-[#B08D57]/25'
                    }`}
                  >
                    <p className="text-[11px]">{m.text}</p>
                    {m.links && m.links.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 mt-2">
                        {m.links.map((lnk) =>
                          lnk.href.startsWith('http') ? (
                            <a
                              key={lnk.href}
                              href={lnk.href}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#6B0F26]/10 dark:bg-[#B08D57]/20 text-[#6B0F26] dark:text-[#DFCA9B] text-[10px] font-semibold hover:underline"
                            >
                              <span>{lnk.label}</span>
                              <ExternalLink size={10} />
                            </a>
                          ) : (
                            <Link
                              key={lnk.href}
                              href={lnk.href}
                              onClick={() => setIsOpen(false)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#6B0F26]/10 dark:bg-[#B08D57]/20 text-[#6B0F26] dark:text-[#DFCA9B] text-[10px] font-semibold hover:underline"
                            >
                              <span>{lnk.label}</span>
                            </Link>
                          )
                        )}
                      </div>
                    )}
                  </div>
                </div>
              ))}
              {isThinking && (
                <div className="flex items-start">
                  <div className="px-3 py-2 rounded-2xl bg-[#F2E6D5]/75 dark:bg-[#1C1613] border border-[#B08D57]/25 text-[11px] text-[#8C6E3D] dark:text-[#DFCA9B] animate-pulse">
                    {isArabic ? 'جاري التحقق من الكتالوج والمخزون...' : 'Checking live collection & stock...'}
                  </div>
                </div>
              )}
            </div>

            {/* Quick Suggestion Chips */}
            <div className="px-3 pb-2 flex flex-wrap gap-1.5">
              {quickChips.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => openChatWithPreset(chip)}
                  className="px-2.5 py-1 rounded-full border border-[#B08D57]/40 bg-[#F2E6D5]/40 dark:bg-[#1C1613] hover:border-[#6B0F26] text-[10px] text-[#3A332D] dark:text-[#DFCA9B] cursor-pointer transition-colors"
                >
                  {chip}
                </button>
              ))}
            </div>

            {/* Input */}
            <form
              onSubmit={handleSend}
              className="p-2.5 border-t border-[#B08D57]/25 bg-[#F2E6D5]/30 dark:bg-[#1A1512] flex items-center gap-2"
            >
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={isArabic ? 'اكتب سؤالك باختصار...' : 'Ask a quick question...'}
                className="flex-1 px-3 py-2 rounded-full bg-[#FBF6EE] dark:bg-[#14100E] border border-[#B08D57]/35 text-[11px] text-[#14110F] dark:text-[#FBF6EE] focus:outline-none focus:border-[#6B0F26]"
              />
              <button
                type="submit"
                aria-label={isArabic ? 'إرسال' : 'Send'}
                className="p-2 rounded-full bg-[#6B0F26] hover:bg-[#500A1B] text-white cursor-pointer transition-colors"
              >
                <Send size={13} />
              </button>
            </form>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Subtle Floating Trigger Button */}
      <motion.button
        type="button"
        onClick={() => {
          setNudge(null);
          setIsOpen((v) => !v);
        }}
        whileHover={{ scale: 1.05 }}
        whileTap={{ scale: 0.95 }}
        aria-label={isArabic ? 'مساعد التصفح الذكي' : 'Smart UX Concierge'}
        className="flex items-center gap-2 px-3.5 py-2.5 rounded-full shadow-xl border border-[#B08D57]/60 bg-[#260711]/95 backdrop-blur-md text-[#DFCA9B] hover:border-[#DFCA9B] hover:shadow-[0_8px_24px_rgba(176,141,87,0.35)] cursor-pointer transition-all"
      >
        <MessageSquareHeart size={16} />
        <span className="hidden sm:inline text-[10px] font-display tracking-widest uppercase">
          {isArabic ? 'مساعدة سريعة' : 'Quick Help'}
        </span>
      </motion.button>
    </aside>
  );
};
