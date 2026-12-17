'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Heart, Share2, ShoppingBag, Trash2 } from 'lucide-react';
import { CANONICAL_PERFUMES, getStoredCatalog, PerfumeData } from '@/lib/catalog';
import { useWishlistStore } from '@/store/wishlistStore';
import { useCartStore } from '@/store/cartStore';
import { useUIStore } from '@/store/uiStore';
import { ProductCard } from '@/components/product/ProductCard';
import { WaxSeal } from '@/components/ui/WaxSeal';
import { BotanicalPattern } from '@/components/ui/BotanicalPattern';

export default function WishlistPage() {
  const pathname = usePathname();
  const isArabic = Boolean(pathname?.startsWith('/ar'));
  const { slugs, clearWishlist } = useWishlistStore();
  const { addItem } = useCartStore();
  const { openCart } = useUIStore();
  const [catalog, setCatalog] = useState<PerfumeData[]>(CANONICAL_PERFUMES);

  useEffect(() => {
    setCatalog(getStoredCatalog());
    fetch('/api/v1/products')
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (Array.isArray(json?.data) && json.data.length > 0) {
          setCatalog(json.data);
        }
      })
      .catch(() => {});
  }, []);

  const items = useMemo(
    () =>
      slugs
        .map((s) => catalog.find((p) => p.slug === s))
        .filter((p): p is PerfumeData => Boolean(p && p.is_hidden !== true)),
    [slugs, catalog]
  );

  const handleShareGiftHint = () => {
    if (typeof window === 'undefined' || items.length === 0) return;
    const origin = window.location.origin;
    const lines = items.map((p) => {
      const name = isArabic ? p.name_ar : p.name_en;
      const url = `${origin}${isArabic ? '/ar' : ''}/product/${p.slug}`;
      return `• ${name}: ${url}`;
    });
    const msg = isArabic
      ? `✨ قائمة أمنياتي من دار لافينوس (L’VENUS Gift Wishlist):\n${lines.join('\n')}`
      : `✨ My L’VENUS Maison Gift Wishlist:\n${lines.join('\n')}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, '_blank', 'noopener,noreferrer');
  };

  const handleAddAllToCart = () => {
    let addedAny = false;
    for (const p of items) {
      const avail =
        p.variants.find((v) => v.is_default && v.stock > 0) ||
        p.variants.find((v) => v.stock > 0);
      if (!avail) continue;
      const payload: any = {
        id: p.id,
        slug: p.slug,
        name_en: p.name_en,
        name_ar: p.name_ar,
        images: [{ id: 1, product_id: p.id, url: p.images.bottle, alt_en: p.name_en, alt_ar: p.name_ar, sort_order: 1 }],
        variants: p.variants,
      };
      addItem(payload, avail, 1);
      addedAny = true;
    }
    if (addedAny) openCart();
  };

  return (
    <div
      dir={isArabic ? 'rtl' : 'ltr'}
      className="relative min-h-screen bg-[#FDFBF7] dark:bg-[#0D0A08] text-[#14110F] dark:text-[#FDFBF7] pt-28 sm:pt-36 pb-24 overflow-hidden"
    >
      <BotanicalPattern opacity={0.04} />
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10 space-y-10">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 border-b border-[#B08D57]/25 pb-8">
          <div className="space-y-2">
            <span className="font-display text-xs tracking-[0.3em] uppercase text-[#B08D57] block">
              {isArabic ? 'مختاراتك الخاصة' : 'Your Private Curation'}
            </span>
            <h1
              className="text-3xl sm:text-5xl uppercase tracking-wider"
              style={{ fontFamily: isArabic ? "'Noto Naskh Arabic', serif" : "'Cormorant Garamond', Georgia, serif" }}
            >
              {isArabic ? 'قائمة الأمنيات والمفضلة' : 'Maison Wishlist'}
            </h1>
            <p className="text-xs sm:text-sm text-[#3A332D]/75 dark:text-[#DFCA9B]/75">
              {isArabic
                ? `${items.length} إبداعات محفوظة — يمكنك مشاركتها كتلميح هدية راقٍ عبر واتساب.`
                : `${items.length} saved creations — shareable as a luxury gift hint via WhatsApp.`}
            </p>
          </div>

          {items.length > 0 && (
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={handleShareGiftHint}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#173D2D] hover:bg-[#1E4D39] text-[#FDFBF7] border border-[#B08D57]/50 font-display text-xs uppercase tracking-wider transition-colors cursor-pointer shadow-sm"
              >
                <Share2 size={14} />
                <span>{isArabic ? 'مشاركة كتلميح هدية (واتساب)' : 'Share Gift Hint (WhatsApp)'}</span>
              </button>
              <button
                type="button"
                onClick={handleAddAllToCart}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#14110F] dark:bg-[#6B0F26] hover:bg-[#6B0F26] text-[#FDFBF7] font-display text-xs uppercase tracking-wider transition-colors cursor-pointer shadow-sm"
              >
                <ShoppingBag size={14} />
                <span>{isArabic ? 'أضف المتاح للحقيبة' : 'Add All to Bag'}</span>
              </button>
              <button
                type="button"
                onClick={clearWishlist}
                className="p-2.5 rounded-full border border-[#B08D57]/30 hover:border-red-500/50 text-[#3A332D]/70 dark:text-[#DFCA9B]/70 hover:text-red-600 transition-colors cursor-pointer"
                title={isArabic ? 'مسح القائمة' : 'Clear wishlist'}
              >
                <Trash2 size={15} />
              </button>
            </div>
          )}
        </div>

        {items.length === 0 ? (
          <div className="py-20 text-center space-y-5 max-w-md mx-auto">
            <div className="flex justify-center">
              <WaxSeal size={60} />
            </div>
            <h2 className="font-display text-xl uppercase tracking-widest">
              {isArabic ? 'قائمة مفضلتك فارغة حالياً' : 'Your Wishlist Is Empty'}
            </h2>
            <p className="text-xs sm:text-sm text-[#3A332D]/70 dark:text-[#DFCA9B]/70">
              {isArabic
                ? 'اضغطي على علامة القلب (♥) أعلى أي عطر أو ليب جلوس لحفظه هنا ومشاركته متى شئتِ.'
                : 'Tap the heart icon (♥) on any fragrance or lip elixir to curate your personal wishlist.'}
            </p>
            <Link
              href={isArabic ? '/ar/shop' : '/shop'}
              className="inline-flex items-center gap-2 px-7 py-3 rounded-full bg-[#14110F] dark:bg-[#B08D57] text-[#FDFBF7] dark:text-[#14110F] font-display text-xs uppercase tracking-widest hover:bg-[#6B0F26] transition-colors"
            >
              <Heart size={14} />
              <span>{isArabic ? 'استكشف الإبداعات' : 'Explore Collection'}</span>
            </Link>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-8">
            {items.map((perfume) => (
              <ProductCard key={perfume.id} perfume={perfume} isArabic={isArabic} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
