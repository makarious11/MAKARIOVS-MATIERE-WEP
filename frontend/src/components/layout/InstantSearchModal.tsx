'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Search, X, Sparkles } from 'lucide-react';
import { CANONICAL_PERFUMES, getStoredCatalog, PerfumeData } from '@/lib/catalog';
import { Price } from '@/components/ui/Price';
import { trackCommerceEvent } from '@/lib/analytics';

interface InstantSearchModalProps {
  isOpen: boolean;
  onClose: () => void;
  isArabic: boolean;
}

export const InstantSearchModal: React.FC<InstantSearchModalProps> = ({
  isOpen,
  onClose,
  isArabic,
}) => {
  const [query, setQuery] = useState('');
  const [catalog, setCatalog] = useState<PerfumeData[]>(CANONICAL_PERFUMES);

  useEffect(() => {
    if (!isOpen) return;
    setCatalog(getStoredCatalog());
    fetch('/api/v1/products')
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (Array.isArray(json?.data) && json.data.length > 0) setCatalog(json.data);
      })
      .catch(() => {});
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  const results = useMemo(() => {
    const visible = catalog.filter((p) => p.is_hidden !== true);
    const q = query.trim().toLowerCase();
    if (!q) return visible.slice(0, 6);
    return visible
      .filter((p) => {
        const hay = [
          p.name_ar,
          p.name_en,
          p.tagline_ar,
          p.tagline_en,
          p.family_ar,
          p.family_en,
          ...(p.top_notes_ar || []),
          ...(p.top_notes_en || []),
          ...(p.heart_notes_ar || []),
          ...(p.heart_notes_en || []),
          ...(p.base_notes_ar || []),
          ...(p.base_notes_en || []),
        ]
          .join(' ')
          .toLowerCase();
        return hay.includes(q);
      })
      .slice(0, 8);
  }, [query, catalog]);

  if (!isOpen) return null;

  return (
    <div
      dir={isArabic ? 'rtl' : 'ltr'}
      className="fixed inset-0 z-[110] flex items-start justify-center pt-20 sm:pt-28 px-4"
    >
      <div
        onClick={onClose}
        className="fixed inset-0 bg-[#0D0A08]/75 backdrop-blur-sm"
      />
      <div className="relative z-10 w-full max-w-2xl rounded-3xl bg-[#FDFBF7] dark:bg-[#161210] border border-[#B08D57]/40 shadow-2xl overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-[#B08D57]/25 flex items-center gap-3">
          <Search size={18} className="text-[#B08D57] shrink-0" />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              if (e.target.value.trim().length >= 3) {
                trackCommerceEvent('Search', { search_string: e.target.value.trim() });
              }
            }}
            placeholder={
              isArabic
                ? 'ابحث باسم العطر، النوتة (عود، ورد، عنبر، فانيليا)، أو الليب جلوس...'
                : 'Search fragrances, notes (oud, rose, amber), or lip gloss...'
            }
            className="flex-1 bg-transparent text-sm text-[#14110F] dark:text-[#FDFBF7] focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-full hover:bg-[#B08D57]/15 text-[#14110F] dark:text-[#FDFBF7] cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        <div className="max-h-[60vh] overflow-y-auto p-4 space-y-2">
          {results.length === 0 ? (
            <p className="py-8 text-center text-xs text-[#8C6E3D] dark:text-[#DFCA9B]/75">
              {isArabic ? 'لا توجد نتائج مطابقة. جرّب البحث بنوتة عطرية مثل "عود" أو "ورد".' : 'No matching creations found.'}
            </p>
          ) : (
            results.map((p) => {
              const lowestPrice = Math.min(...(p.variants.map((v) => v.price) || [0]));
              return (
                <Link
                  key={p.id}
                  href={`${isArabic ? '/ar' : ''}/product/${p.slug}`}
                  onClick={onClose}
                  className="flex items-center gap-4 p-3 rounded-2xl hover:bg-[#F2E6D5]/70 dark:hover:bg-[#260711] transition-colors border border-transparent hover:border-[#B08D57]/30"
                >
                  <img
                    src={p.images.bottle}
                    alt={isArabic ? p.name_ar : p.name_en}
                    className="w-12 h-14 object-contain rounded-lg bg-[#F2E6D5]/50 dark:bg-[#1E1714] p-1 shrink-0"
                  />
                  <div className="flex-1 min-w-0">
                    <h4 className="font-display text-sm uppercase tracking-wider text-[#14110F] dark:text-[#FDFBF7] truncate">
                      {isArabic ? p.name_ar : p.name_en}
                    </h4>
                    <p className="text-xs text-[#8C6E3D] dark:text-[#DFCA9B]/80 truncate">
                      {isArabic ? p.tagline_ar : p.tagline_en}
                    </p>
                  </div>
                  <div className="font-display text-xs font-semibold text-[#6B0F26] dark:text-[#D4AF37] shrink-0">
                    <Price amount={lowestPrice} />
                  </div>
                </Link>
              );
            })
          )}
        </div>

        <div className="px-5 py-3 bg-[#F2E6D5]/60 dark:bg-[#1E1714] border-t border-[#B08D57]/20 flex items-center justify-between text-[11px]">
          <Link
            href={isArabic ? '/ar/quiz' : '/quiz'}
            onClick={onClose}
            className="inline-flex items-center gap-1.5 font-display text-[#6B0F26] dark:text-[#D4AF37] hover:underline"
          >
            <Sparkles size={12} />
            <span>{isArabic ? 'محتار؟ جرّب اختبار اختيار العطر في 30 ثانية' : 'Unsure? Take the 30-second Scent Finder Quiz'}</span>
          </Link>
          <Link
            href={isArabic ? '/ar/track' : '/track'}
            onClick={onClose}
            className="font-display text-[#3A332D]/75 dark:text-[#DFCA9B]/75 hover:underline"
          >
            {isArabic ? 'تتبع طلبك' : 'Track Order'}
          </Link>
        </div>
      </div>
    </div>
  );
};
