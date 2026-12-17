'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Sparkles, ShoppingBag, RotateCcw, Compass } from 'lucide-react';
import { CANONICAL_PERFUMES, getStoredCatalog, PerfumeData } from '@/lib/catalog';
import { useCartStore } from '@/store/cartStore';
import { useUIStore } from '@/store/uiStore';
import { Price } from '@/components/ui/Price';
import { WaxSeal } from '@/components/ui/WaxSeal';
import { BotanicalPattern } from '@/components/ui/BotanicalPattern';
import { trackCommerceEvent } from '@/lib/analytics';

export default function OlfactoryQuizPage() {
  const pathname = usePathname();
  const isArabic = Boolean(pathname?.startsWith('/ar'));
  const [catalog, setCatalog] = useState<PerfumeData[]>(CANONICAL_PERFUMES);
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [world, setWorld] = useState<string>('');
  const [moment, setMoment] = useState<string>('');
  const [result, setResult] = useState<PerfumeData | null>(null);
  const { addItem } = useCartStore();
  const { openCart } = useUIStore();

  useEffect(() => {
    setCatalog(getStoredCatalog());
    fetch('/api/v1/products')
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (Array.isArray(json?.data) && json.data.length > 0) setCatalog(json.data);
      })
      .catch(() => {});
  }, []);

  const worlds = [
    { id: 'floral', ar: 'زهور ملكية ونيرولي مشرق', en: 'Royal Florals & Luminous Neroli' },
    { id: 'amber', ar: 'عنبر دافئ وفانيليا مخملية', en: 'Golden Amber & Velvety Vanilla' },
    { id: 'woody', ar: 'أخشاب الأرز والبردي العتيق', en: 'Sacred Cedar & Ancient Papyrus' },
    { id: 'oud', ar: 'عود كمبودي وزعفران مهيب', en: 'Sovereign Oud & Royal Saffron' },
  ];

  const moments = [
    { id: 'day', ar: 'حضور نهاري راقٍ ومنعش', en: 'Refined Daytime Radiance' },
    { id: 'signature', ar: 'بصمة شخصية يومية لا تُنسى', en: 'Unforgettable Daily Signature' },
    { id: 'night', ar: 'سهرات ملكية وفوحان آسر', en: 'Majestic Evening & Gala Sillage' },
  ];

  const pickMatch = (w: string, m: string) => {
    let targetSlug = 'la-fleur-du-nil';
    if (w === 'oud' || m === 'night') targetSlug = 'al-oud-al-aswad';
    else if (w === 'amber') targetSlug = 'ambre-dalexandrie';
    else if (w === 'woody') targetSlug = 'bois-de-louxor';

    const found =
      catalog.find((p) => p.slug === targetSlug && p.is_hidden !== true) ||
      catalog.find((p) => p.family === w && p.is_hidden !== true) ||
      catalog[0];
    setResult(found);
    setStep(3);
    trackCommerceEvent('Lead', {
      content_ids: [found.slug],
      content_name: isArabic ? found.name_ar : found.name_en,
    });
  };

  const handleAcquire = () => {
    if (!result) return;
    const variant = result.variants.find((v) => (v.stock ?? 0) > 0) || result.variants[0];
    if (!variant) return;
    const payload: any = {
      id: result.id,
      slug: result.slug,
      name_en: result.name_en,
      name_ar: result.name_ar,
      images: [{ id: 1, product_id: result.id, url: result.images.bottle, alt_en: result.name_en, alt_ar: result.name_ar, sort_order: 1 }],
      variants: result.variants,
    };
    addItem(payload, variant, 1);
    openCart();
  };

  return (
    <div
      dir={isArabic ? 'rtl' : 'ltr'}
      className="relative min-h-screen bg-[#0D0A08] text-[#FDFBF7] pt-28 sm:pt-36 pb-24 overflow-hidden"
    >
      <BotanicalPattern opacity={0.05} />
      <div className="max-w-3xl mx-auto px-4 sm:px-6 relative z-10 space-y-10 text-center">
        <div className="space-y-3">
          <span className="inline-flex items-center gap-2 font-display text-xs tracking-[0.3em] uppercase text-[#D4AF37]">
            <Compass size={14} />
            {isArabic ? 'الاستشارة العطرية الخاصة' : 'Private Olfactory Consultation'}
          </span>
          <h1
            className="text-3xl sm:text-5xl uppercase tracking-wider"
            style={{ fontFamily: isArabic ? "'Noto Naskh Arabic', serif" : "'Cormorant Garamond', Georgia, serif" }}
          >
            {isArabic ? 'اكتشف بصمتك العطرية' : 'Discover Your Signature Extrait'}
          </h1>
        </div>

        <div className="p-7 sm:p-10 rounded-3xl bg-[#161210] border border-[#B08D57]/35 shadow-2xl space-y-8">
          {step === 1 && (
            <div className="space-y-6">
              <h2 className="font-display text-lg sm:text-xl text-[#DFCA9B]">
                {isArabic ? '١. أي عالم عطري يجذب روحك أكثر؟' : '1. Which olfactory world speaks to your spirit?'}
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {worlds.map((w) => (
                  <button
                    key={w.id}
                    type="button"
                    onClick={() => {
                      setWorld(w.id);
                      setStep(2);
                    }}
                    className="p-5 rounded-2xl bg-[#1E1714] hover:bg-[#6B0F26]/40 border border-[#B08D57]/30 hover:border-[#D4AF37] text-sm font-display tracking-wide transition-all cursor-pointer"
                  >
                    {isArabic ? w.ar : w.en}
                  </button>
                ))}
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-6">
              <h2 className="font-display text-lg sm:text-xl text-[#DFCA9B]">
                {isArabic ? '٢. متى تودّ أن يتألق حضورك بهذا العطر؟' : '2. When do you envision wearing this creation?'}
              </h2>
              <div className="grid grid-cols-1 gap-3.5">
                {moments.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      setMoment(m.id);
                      pickMatch(world, m.id);
                    }}
                    className="p-4 rounded-2xl bg-[#1E1714] hover:bg-[#6B0F26]/40 border border-[#B08D57]/30 hover:border-[#D4AF37] text-sm font-display tracking-wide transition-all cursor-pointer"
                  >
                    {isArabic ? m.ar : m.en}
                  </button>
                ))}
              </div>
            </div>
          )}

          {step === 3 && result && (
            <div className="space-y-6">
              <div className="flex justify-center">
                <WaxSeal size={42} />
              </div>
              <span className="text-xs font-display uppercase tracking-[0.25em] text-[#D4AF37] block">
                {isArabic ? 'ترشيح الدار الأمثل لك' : 'Your Bespoke Maison Match'}
              </span>
              <div className="flex flex-col sm:flex-row items-center gap-6 bg-[#1E1714] p-6 rounded-2xl border border-[#B08D57]/30 text-start">
                <img
                  src={result.images.bottle}
                  alt={isArabic ? result.name_ar : result.name_en}
                  className="w-28 h-36 object-contain shrink-0"
                />
                <div className="space-y-2 flex-1">
                  <h3 className="font-display text-2xl uppercase tracking-wider text-[#FDFBF7]">
                    {isArabic ? result.name_ar : result.name_en}
                  </h3>
                  <p className="text-xs sm:text-sm text-[#DFCA9B] italic">
                    {isArabic ? result.tagline_ar : result.tagline_en}
                  </p>
                  <div className="text-lg font-display text-[#D4AF37] pt-1">
                    <Price amount={result.variants[0]?.price || 0} />
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={handleAcquire}
                  className="inline-flex items-center gap-2 px-7 py-3 rounded-full bg-[#6B0F26] hover:bg-[#8B1835] text-[#FDFBF7] border border-[#D4AF37]/50 font-display text-xs uppercase tracking-widest cursor-pointer transition-colors"
                >
                  <ShoppingBag size={14} />
                  <span>{isArabic ? 'أضف للحقيبة الآن' : 'Add to Bag'}</span>
                </button>
                <Link
                  href={`${isArabic ? '/ar' : ''}/product/${result.slug}`}
                  className="inline-flex items-center gap-2 px-6 py-3 rounded-full border border-[#B08D57]/50 hover:border-[#D4AF37] text-[#DFCA9B] font-display text-xs uppercase tracking-widest transition-colors"
                >
                  <Sparkles size={14} />
                  <span>{isArabic ? 'اكتشف تفاصيل العطر' : 'Explore Creation'}</span>
                </Link>
                <button
                  type="button"
                  onClick={() => {
                    setStep(1);
                    setResult(null);
                  }}
                  className="p-3 rounded-full border border-white/15 hover:border-[#B08D57] text-white/70 cursor-pointer"
                  title={isArabic ? 'إعادة الاختبار' : 'Retake quiz'}
                >
                  <RotateCcw size={14} />
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
