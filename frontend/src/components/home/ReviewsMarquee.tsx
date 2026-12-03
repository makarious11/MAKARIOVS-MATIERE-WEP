'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Star } from 'lucide-react';
import { CANONICAL_PERFUMES } from '@/lib/catalog';

interface ReviewsMarqueeProps {
  isArabic?: boolean;
}

interface MarqueeItem {
  id: string;
  name: string;
  name_ar: string;
  city: string;
  city_ar: string;
  quote_en: string;
  quote_ar: string;
  perfume: string;
  perfume_ar: string;
  rating: number;
}

const CURATED_TESTIMONIALS: MarqueeItem[] = [
  {
    id: 'curated-1',
    name: 'Dr. Farouk El-Baz',
    name_ar: 'د. فاروق الباز',
    city: 'Cairo',
    city_ar: 'القاهرة',
    quote_en: 'The depth of La Fleur du Nil is unlike anything in modern retail perfumery. It evokes royal gardens of antiquity.',
    quote_ar: 'عمق زهرة النيل لا يشبه أي عطر تجاري معاصر، يذكرني بحدائق العصور القديمة الملكية.',
    perfume: 'La Fleur du Nil',
    perfume_ar: 'زهرة النيل',
    rating: 5,
  },
  {
    id: 'curated-2',
    name: 'Hélène Vance',
    name_ar: 'هيلين فانس',
    city: 'Paris',
    city_ar: 'باريس',
    quote_en: 'Bois de Louxor has an extraordinary sillage. Sacred papyrus and ancient cedar that stay close like a second skin.',
    quote_ar: 'خشب الأقصر يمتلك هالة عطرية مذهلة. البردي المقدس والأرز العتيق يلتصقان بالبشرة كجلد ثانٍ.',
    perfume: 'Bois de Louxor',
    perfume_ar: 'خشب الأقصر',
    rating: 5,
  },
  {
    id: 'curated-3',
    name: 'Yasmine Mansour',
    name_ar: 'ياسمين منصور',
    city: 'Alexandria',
    city_ar: 'الإسكندرية',
    quote_en: "Ambre d'Alexandrie is golden, resinous, and deeply comforting. The wax-sealed bottle on my vanity is a true work of art.",
    quote_ar: 'عنبر الإسكندرية دافئ ومريح للنفس لأقصى حد. والزجاجة المختومة بالشمع على طاولة زينتي تحفة فنية حقيقية.',
    perfume: "Ambre d'Alexandrie",
    perfume_ar: 'عنبر الإسكندرية',
    rating: 5,
  },
  {
    id: 'curated-4',
    name: 'Karim Al-Husseini',
    name_ar: 'كريم الحسيني',
    city: 'Dubai',
    city_ar: 'دبي',
    quote_en: 'Al Oud Al Aswad is a masterclass in sovereign prestige. The Cambodian wild oud and saffron projection lasts into the next morning.',
    quote_ar: 'العود الأسود مدرسة في الهيبة والسيادة. فوحان العود الكمبودي والزعفران يدوم لليوم التالي بكل فخامة.',
    perfume: 'Al Oud Al Aswad',
    perfume_ar: 'العود الأسود',
    rating: 5,
  },
  {
    id: 'curated-5',
    name: 'Claire Dupont',
    name_ar: 'كلير دوبون',
    city: 'Lyon',
    city_ar: 'ليون',
    quote_en: 'The packaging presentation, walnut cap, and burgundy wax seal made unboxing feel like a sacred ritual.',
    quote_ar: 'صندوق التقديم الفاخر والغطاء الخشبي وختم الشمع البرغندي جعل تجربة فتح الصندوق طقساً ملكياً مقدساً.',
    perfume: 'L’VENUS Coffret',
    perfume_ar: 'صندوق لوفينوس',
    rating: 5,
  },
];

export const ReviewsMarquee: React.FC<ReviewsMarqueeProps> = ({ isArabic = false }) => {
  const [liveItems, setLiveItems] = useState<MarqueeItem[]>([]);

  const loadLiveReviews = async () => {
    try {
      const res = await fetch('/api/v1/reviews', { cache: 'no-store' });
      if (!res.ok) return;
      const json = await res.json();
      const rows = Array.isArray(json?.reviews) ? json.reviews : [];

      const mapped: MarqueeItem[] = rows
        .filter((r: any) => r && r.name && (r.body_ar || r.body_en))
        .slice(0, 20)
        .map((r: any) => {
          const prod = CANONICAL_PERFUMES.find(
            (p) => p.slug === r.product_slug || String(p.id) === String(r.product_id)
          );
          return {
            id: `live-${r.id}`,
            name: String(r.name),
            name_ar: String(r.name),
            city: r.date || 'Verified Patron',
            city_ar: r.date || 'عميل موثق',
            quote_en: String(r.body_en || r.body_ar),
            quote_ar: String(r.body_ar || r.body_en),
            perfume: prod?.name_en || r.product_slug || 'L’VENUS',
            perfume_ar: prod?.name_ar || r.product_slug || 'لوفينوس',
            rating: Math.min(5, Math.max(1, Number(r.rating) || 5)),
          };
        });

      setLiveItems(mapped);
    } catch {}
  };

  useEffect(() => {
    void loadLiveReviews();
    const onUpdated = () => void loadLiveReviews();
    window.addEventListener('lv_reviews_updated', onUpdated);
    return () => window.removeEventListener('lv_reviews_updated', onUpdated);
  }, []);

  const testimonials = useMemo(() => {
    const seen = new Set<string>();
    const combined: MarqueeItem[] = [];
    for (const item of [...liveItems, ...CURATED_TESTIMONIALS]) {
      const key = `${item.name.trim().toLowerCase()}::${item.quote_ar.trim().toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      combined.push(item);
    }
    return combined;
  }, [liveItems]);

  return (
    <section className="relative bg-[#FDFBF7] dark:bg-[#0D0A08] py-20 sm:py-28 overflow-hidden border-b border-[#B08D57]/20 transition-colors duration-300">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 mb-12 text-center">
        <span className="font-display text-xs tracking-[0.3em] uppercase text-[#B08D57] block mb-2">
          {isArabic ? 'شهادات عملاء الدار' : 'Connoisseurs & Patronage'}
        </span>
        <h2
          className="text-3xl sm:text-5xl uppercase text-[#14110F] dark:text-[#FDFBF7]"
          style={{ fontFamily: isArabic ? "'Noto Naskh Arabic', serif" : "'Cormorant Garamond', Georgia, serif" }}
        >
          {isArabic ? 'أصداء من القاهرة وباريس' : 'Echoes From Le Caire & Paris'}
        </h2>
      </div>

      {/* Infinite Scrolling Track */}
      <div className="relative w-full overflow-hidden" dir="ltr">
        {/* Left & Right Edge Blur Gradients */}
        <div className="absolute top-0 bottom-0 left-0 w-24 bg-gradient-to-r from-[#FDFBF7] dark:from-[#0D0A08] to-transparent z-10 pointer-events-none" />
        <div className="absolute top-0 bottom-0 right-0 w-24 bg-gradient-to-l from-[#FDFBF7] dark:from-[#0D0A08] to-transparent z-10 pointer-events-none" />

        <div className="flex gap-6 w-max animate-marquee hover:[animation-play-state:paused]">
          {[...testimonials, ...testimonials].map((t, idx) => (
            <div
              key={`${t.id}-${idx}`}
              dir={isArabic ? 'rtl' : 'ltr'}
              className="w-80 sm:w-96 p-7 rounded-2xl bg-[#F1EADA] dark:bg-[#161210] border border-[#B08D57]/30 shadow-sm flex flex-col justify-between space-y-4 shrink-0"
            >
              <div className="flex items-center gap-1 text-[#B08D57]">
                {Array.from({ length: t.rating }).map((_, i) => (
                  <Star key={i} size={13} className="fill-[#B08D57]" />
                ))}
              </div>

              <p
                className="text-sm text-[#14110F] dark:text-[#FBF6EE] leading-relaxed italic"
                style={{ fontFamily: isArabic ? "'Amiri', serif" : "'EB Garamond', Georgia, serif" }}
              >
                “{isArabic ? t.quote_ar : t.quote_en}”
              </p>

              <div className="pt-3 border-t border-[#B08D57]/20 flex items-center justify-between text-xs gap-2">
                <div className="min-w-0">
                  <span className="font-display uppercase tracking-wider text-[#14110F] dark:text-[#FBF6EE] font-semibold block truncate">
                    {isArabic ? t.name_ar : t.name}
                  </span>
                  <span className="text-[11px] text-[#3A332D]/70 dark:text-[#DFCA9B]/70 block truncate">
                    {isArabic ? t.city_ar : t.city}
                  </span>
                </div>
                <span className="text-[10px] font-display uppercase tracking-widest text-[#B08D57] bg-[#FBF6EE] dark:bg-[#1E1714] px-2.5 py-1 rounded-full border border-[#B08D57]/30 shrink-0 max-w-[140px] truncate">
                  {isArabic ? t.perfume_ar : t.perfume}
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
};
