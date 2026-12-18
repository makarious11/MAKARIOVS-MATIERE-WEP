'use client';

export const dynamic = 'force-dynamic';

import React, { useState, useEffect, use } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Sparkles,
  ShoppingBag,
  Check,
  Star,
  Heart,
  Droplets,
  ShieldCheck,
  ArrowRight,
  Layers,
  ChevronDown,
} from 'lucide-react';
import {
  LIP_GLOSS_SHADES,
  LipGloss3DBottle,
  ShadeConfig,
} from '@/components/lipgloss/LipGloss3DBottle';
import {
  CANONICAL_PERFUMES,
  getPerfumeBySlug,
  getStoredCatalog,
  PerfumeData,
  saveProductToCatalog,
  addProductReview,
} from '@/lib/catalog';
import { useCartStore } from '@/store/cartStore';
import { useUIStore } from '@/store/uiStore';
import { useWishlistStore } from '@/store/wishlistStore';
import { trackCommerceEvent } from '@/lib/analytics';
import { StarRating } from '@/components/ui/StarRating';
import { WaxSeal } from '@/components/ui/WaxSeal';
import { Price } from '@/components/ui/Price';
import { ProductReviewsSection } from '@/components/product/ProductReviewsSection';

interface PageProps {
  params: Promise<{ locale?: string }>;
}

export default function LipGlossCatalogPage({ params }: PageProps) {
  const resolved = use(params);
  const pathname = usePathname();
  const isArabic = resolved?.locale === 'ar' || pathname?.startsWith('/ar');

  // Active Shade State (Defaults to iconic Dusty Rose)
  const [activeShadeId, setActiveShadeId] = useState<string>('dusty-rose');
  const [isOpenWand, setIsOpenWand] = useState<boolean>(false);
  const [scrollY, setScrollY] = useState<number>(0);
  const [selectedQuantity, setSelectedQuantity] = useState<number>(1);
  const [activeTab, setActiveTab] = useState<'shades' | 'formula' | 'swatches'>('shades');
  const [reviewSubmitted, setReviewSubmitted] = useState<boolean>(false);
  const [reviewName, setReviewName] = useState<string>('');
  const [reviewComment, setReviewComment] = useState<string>('');
  const [reviewRating, setReviewRating] = useState<number>(5);

  const { addItem } = useCartStore();
  const { openCart } = useUIStore();
  const wishlistSlugs = useWishlistStore((s) => s.slugs);
  const toggleWishlist = useWishlistStore((s) => s.toggleItem);

  const handleToggleWishlist = (slug: string, name: string, price: number) => {
    const added = toggleWishlist(slug);
    if (added) {
      trackCommerceEvent('AddToWishlist', {
        content_ids: [slug],
        content_name: name,
        value: price,
        currency: 'EGP',
      });
    }
  };

  const activeShade =
    LIP_GLOSS_SHADES.find((s) => s.id === activeShadeId) || LIP_GLOSS_SHADES[1];

  // Scroll listener for 3D parallax
  useEffect(() => {
    const handleScroll = () => {
      setScrollY(window.scrollY);
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  // Sync with catalog products (start with deterministic SSR catalog to prevent hydration mismatch)
  const [catalogProducts, setCatalogProducts] = useState<PerfumeData[]>(CANONICAL_PERFUMES);
  const [isLipGlossHidden, setIsLipGlossHidden] = useState<boolean>(false);
  useEffect(() => {
    let active = true;
    const sync = () => {
      const all = getStoredCatalog();
      setCatalogProducts(all);
    };
    sync();

    Promise.all([
      fetch('/api/v1/categories', { cache: 'no-store' }).then((res) => res.json()).catch(() => null),
      fetch('/api/v1/products', { cache: 'no-store' }).then((res) => res.json()).catch(() => null),
    ]).then(([catJson, prodJson]) => {
      if (!active) return;
      const activeCats: Array<{ slug: string; is_active?: boolean }> = Array.isArray(catJson?.data)
        ? catJson.data
        : [];
      const soinActive =
        catJson === null || activeCats.some((c) => c.slug === 'soin' && c.is_active !== false);

      if (prodJson?.data && Array.isArray(prodJson.data)) {
        setCatalogProducts(prodJson.data);
        try {
          localStorage.setItem('lvenus_custom_catalog', JSON.stringify(prodJson.data));
        } catch {}
        const hasVisibleLipGloss = prodJson.data.some(
          (p: PerfumeData) =>
            p.is_hidden !== true &&
            (p.category_slug === 'soin' ||
              p.product_type === 'lipgloss' ||
              p.slug.startsWith('lip-gloss') ||
              p.slug === 'elixir-levres-satine')
        );
        setIsLipGlossHidden(!soinActive || !hasVisibleLipGloss);
      } else {
        setIsLipGlossHidden(!soinActive);
      }
    });

    window.addEventListener('lv_catalog_updated', sync);
    window.addEventListener('storage', sync);
    return () => {
      active = false;
      window.removeEventListener('lv_catalog_updated', sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  const activeCatalogProduct =
    catalogProducts.find((p) => p.slug === activeShade.slug) ||
    catalogProducts.find((p) => p.slug === 'elixir-levres-satine');

  const trioProduct =
    catalogProducts.find((p) => p.slug === 'elixir-levres-satine');

  const getProductTotalStock = (prod?: PerfumeData | null): number => {
    if (!prod?.variants || prod.variants.length === 0) return 0;
    return prod.variants.reduce((sum, v) => sum + (v.stock || 0), 0);
  };

  const activeShadeOutOfStock = getProductTotalStock(activeCatalogProduct) <= 0;
  const trioOutOfStock = getProductTotalStock(trioProduct) <= 0;

  const getLivePrice = (prod?: PerfumeData | null, fallback = 750): number => {
    const v = prod?.variants?.find((x) => x.is_default) || prod?.variants?.[0];
    return typeof v?.price === 'number' && v.price > 0 ? v.price : fallback;
  };
  const getLiveCompareAt = (prod?: PerfumeData | null): number | null => {
    const v = prod?.variants?.find((x) => x.is_default) || prod?.variants?.[0];
    return typeof v?.compare_at_price === 'number' && v.compare_at_price > (v?.price || 0)
      ? v.compare_at_price
      : null;
  };

  const activeShadePrice = getLivePrice(activeCatalogProduct, 750);
  const activeShadeCompareAt = getLiveCompareAt(activeCatalogProduct);
  const trioPrice = getLivePrice(trioProduct, 1850);
  const trioCompareAt = getLiveCompareAt(trioProduct) ?? (activeShadePrice * 3 > trioPrice ? activeShadePrice * 3 : null);
  const trioSavings = trioCompareAt && trioCompareAt > trioPrice ? trioCompareAt - trioPrice : 0;

  // Add individual shade to cart
  const handleAddToCart = (shade: ShadeConfig, isTrio = false) => {
    const targetProd = isTrio
      ? trioProduct
      : catalogProducts.find((p) => p.slug === shade.slug) ||
        getPerfumeBySlug(shade.slug) ||
        activeCatalogProduct;
    if (!targetProd) return;

    const variant =
      targetProd.variants?.find((v) => v.stock > 0) ||
      targetProd.variants?.[0];

    if (!variant || (variant.stock ?? 0) <= 0) {
      return;
    }

    const cartItem: any = {
      id: targetProd.id,
      slug: targetProd.slug,
      name_en: isTrio
        ? 'Élixir Lèvres Satiné — Complete Shade Trio'
        : `Élixir Lèvres Satiné — ${shade.name_en}`,
      name_ar: isTrio
        ? 'مجموعة الليب جلوس الثلاثية الكاملة'
        : `ليب جلوس لافينوس — ${shade.name_ar}`,
      images: [
        {
          id: 1,
          product_id: targetProd.id,
          url: isTrio ? '/images/lipgloss/shade-collection-trio.jpg' : shade.image_bottle,
          alt_en: shade.name_en,
          alt_ar: shade.name_ar,
          sort_order: 1,
        },
      ],
      variants: [variant],
    };

    addItem(cartItem, variant, selectedQuantity);
    openCart();
  };

  // Submit Review
  const handleReviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewName.trim() || !reviewComment.trim()) return;

    const targetSlug = activeShade.slug;
    addProductReview(targetSlug, {
      name: reviewName.trim(),
      rating: reviewRating,
      body_ar: reviewComment.trim(),
      body_en: reviewComment.trim(),
    });

    fetch('/api/v1/reviews', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: reviewName.trim(),
        rating: reviewRating,
        body: reviewComment.trim(),
        product_slug: targetSlug,
      }),
    }).catch(() => {});

    setReviewSubmitted(true);
    setReviewName('');
    setReviewComment('');
    setTimeout(() => setReviewSubmitted(false), 5000);
  };

  if (isLipGlossHidden) {
    return (
      <div
        dir={isArabic ? 'rtl' : 'ltr'}
        className="min-h-screen bg-[#FCF8F5] dark:bg-[#120D0F] text-[#24171A] dark:text-[#FBF6EE] flex items-center justify-center px-6 py-32"
      >
        <div className="max-w-md text-center space-y-6">
          <WaxSeal size={56} className="mx-auto" />
          <h1 className="font-display text-2xl sm:text-3xl uppercase tracking-widest">
            {isArabic ? 'هذا القسم غير متاح حالياً' : 'Collection Currently Unavailable'}
          </h1>
          <p className="text-sm text-stone-600 dark:text-stone-300 leading-relaxed">
            {isArabic
              ? 'مجموعة الليب جلوس مخفية مؤقتاً من المتجر. يمكنك تصفح باقي إصدارات لافينوس المتاحة الآن.'
              : 'The Lip Gloss collection is temporarily unavailable. Explore our currently available L’VENUS creations.'}
          </p>
          <Link
            href={isArabic ? '/ar/shop' : '/shop'}
            className="inline-flex items-center gap-2 px-7 py-3 rounded-full bg-[#6B0F26] hover:bg-[#8B1835] text-[#FBF6EE] font-display text-xs uppercase tracking-widest transition-colors"
          >
            <span>{isArabic ? 'العودة للمتجر' : 'Return to Shop'}</span>
            <ArrowRight size={14} className={isArabic ? 'rotate-180' : ''} />
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div
      dir={isArabic ? 'rtl' : 'ltr'}
      className="min-h-screen bg-[#FCF8F5] dark:bg-[#120D0F] text-[#24171A] dark:text-[#FBF6EE] transition-colors duration-500 overflow-x-hidden selection:bg-[#B67583]/20"
    >
      {/* ──────────────────────────────────────────────────────────
          1. IMMERSIVE HAUTE COSMÉTIQUE HERO WITH 3D INTERACTIVE BOTTLE
      ────────────────────────────────────────────────────────── */}
      <section className="relative min-h-[94vh] lg:min-h-screen flex items-center justify-center pt-28 pb-16 px-4 sm:px-8 overflow-hidden bg-[#FAF2ED] dark:bg-[#130E10] transition-colors duration-300">
        {/* Soft Couture Atmosphere Glow */}
        <div
          className="absolute inset-0 -z-10 transition-all duration-1000 opacity-70 dark:opacity-35"
          style={{
            background: `radial-gradient(120% 100% at 50% 20%, ${activeShade.hex}28 0%, transparent 72%)`,
          }}
        />

        {/* Subtle Luxury Damask Rose Silhouette Watermark */}
        <div className="absolute inset-0 -z-10 opacity-[0.035] bg-[radial-gradient(#B67583_1px,transparent_1px)] [background-size:24px_24px] pointer-events-none" />

        <div className="max-w-7xl mx-auto w-full grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-8 items-center">
          {/* Left Column: Couture Editorial Narrative */}
          <div className="lg:col-span-6 space-y-6 text-center lg:text-start z-10">
            <motion.div
              initial={{ opacity: 0, y: 15 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6 }}
              className="inline-flex items-center gap-2.5 px-4 py-1.5 rounded-full backdrop-blur-md bg-white/70 dark:bg-stone-900/60 border border-[#B08D57]/30 text-xs font-display tracking-[0.25em] uppercase text-[#8C4A5A] dark:text-[#DFCA9B]"
            >
              <Sparkles size={12} className="text-[#B08D57]" />
              <span>
                {isArabic
                  ? 'مجموعة الليب جلوس الفاخرة'
                  : 'Chapitre II · L’VENUS Lip Gloss Collection'}
              </span>
            </motion.div>

            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.7, delay: 0.1 }}
              className="space-y-3"
            >
              <h1 className="font-display text-3xl sm:text-5xl lg:text-6xl font-light tracking-wide uppercase leading-tight text-[#2B171D] dark:text-[#FBF6EE]">
                {isArabic ? (
                  <>
                    مجموعة الظلال{' '}
                    <span className="text-[#B67583] dark:text-[#E8A5B2]">الملكية</span>
                  </>
                ) : (
                  <>
                    THE SHADE{' '}
                    <span className="font-script lowercase text-4xl sm:text-6xl lg:text-7xl text-[#B67583] dark:text-[#E8A5B2] block sm:inline">
                      collection
                    </span>
                  </>
                )}
              </h1>
              <p className="font-script text-lg sm:text-2xl text-[#8C4A5A] dark:text-[#DFCA9B] italic">
                {isArabic
                  ? 'ليب جلوس بلمعان زجاجي — بورد الإسكندرية وبلح الصحراء'
                  : 'L’VENUS Lip Gloss · Plumping Mirror-Glass Radiance'}
              </p>
            </motion.div>

            <motion.p
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.7, delay: 0.2 }}
              className="font-body text-sm sm:text-base text-stone-600 dark:text-stone-300 max-w-xl mx-auto lg:mx-0 leading-relaxed"
            >
              {isArabic
                ? 'ثلاث درجات أيقونية صيغت ببراعة خيميائية فائقة النقاء: قطرات الورد الدمشقي المقطر على البارد، وزيت بذور بلح الصحراء، وحمض الهيالورونيك النباتي. لمعان زجاجي فائق الأنوثة وامتلاء مخملي فوري خالٍ تماماً من اللزوجة.'
                : 'An exquisite alchemy of couture radiance and deep cellular care. Three bespoke shades distilled with Alexandrian Damask rose petals, desert date seed oil, and botanical squalane. Non-sticky mirror gloss that cushions the lips in lasting hydration.'}
            </motion.p>

            {/* Interactive Shade Swatch Circles (Direct Selection) */}
            <div className="pt-2 flex flex-col items-center lg:items-start gap-3">
              <span className="font-display text-xs tracking-widest uppercase text-stone-500 dark:text-stone-400">
                {isArabic ? 'اختر الدرجة للاستعراض:' : 'Select Shade Presentation:'}
              </span>
              <div className="flex items-center gap-4 p-2 rounded-full backdrop-blur-md bg-white/60 dark:bg-stone-900/60 border border-[#B08D57]/30 shadow-sm">
                {LIP_GLOSS_SHADES.map((s) => {
                  const isSelected = s.id === activeShadeId;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setActiveShadeId(s.id)}
                      className="group relative flex items-center gap-2 p-1.5 rounded-full transition-all cursor-pointer"
                    >
                      <span
                        className={`w-7 h-7 sm:w-8 sm:h-8 rounded-full border-2 transition-transform duration-300 flex items-center justify-center ${
                          isSelected
                            ? 'scale-110 border-[#14110F] dark:border-white shadow-md'
                            : 'border-white/80 hover:scale-105'
                        }`}
                        style={{ backgroundColor: s.hex }}
                      >
                        {isSelected && <Check size={13} className="text-white drop-shadow-sm" />}
                      </span>
                      <span
                        className={`text-xs font-display tracking-wider pe-2 ${
                          isSelected
                            ? 'font-bold text-[#2B171D] dark:text-white'
                            : 'text-stone-500 dark:text-stone-400'
                        }`}
                      >
                        {isArabic ? s.name_ar.split('—')[0] : s.name_en.split('—')[0]}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Pricing & 1-Click Purchase */}
            <div className="pt-4 flex flex-wrap items-center justify-center lg:justify-start gap-4">
              <div className="flex flex-wrap items-baseline gap-2.5">
                <span className="font-display text-3xl font-semibold text-[#2B171D] dark:text-[#FBF6EE]">
                  <Price amount={activeShadePrice} />
                </span>
                {activeShadeCompareAt && (
                  <>
                    <span className="text-sm text-stone-400 line-through decoration-stone-400/80">
                      <Price amount={activeShadeCompareAt} />
                    </span>
                    <span className="text-xs font-display px-2.5 py-0.5 rounded-full bg-emerald-600/15 text-emerald-700 dark:text-emerald-300 font-semibold">
                      {isArabic ? (
                        <>وفر <Price amount={activeShadeCompareAt - activeShadePrice} /></>
                      ) : (
                        <>Save <Price amount={activeShadeCompareAt - activeShadePrice} /></>
                      )}
                    </span>
                  </>
                )}
              </div>

              <button
                type="button"
                disabled={activeShadeOutOfStock}
                onClick={() => handleAddToCart(activeShade)}
                className={`px-8 py-3.5 rounded-full font-display text-xs uppercase tracking-[0.25em] text-white shadow-xl transition-all flex items-center gap-3 ${
                  activeShadeOutOfStock
                    ? 'opacity-60 cursor-not-allowed bg-stone-600'
                    : 'hover:shadow-2xl hover:scale-105 cursor-pointer'
                }`}
                style={activeShadeOutOfStock ? undefined : { backgroundColor: activeShade.hex }}
              >
                <ShoppingBag size={16} />
                <span>
                  {activeShadeOutOfStock
                    ? (isArabic ? 'نفذت الكمية' : 'Out of Stock')
                    : isArabic
                    ? `إضافة درجة ${activeShade.name_ar} للحقيبة`
                    : `Add ${activeShade.name_en} To Bag`}
                </span>
              </button>

              <button
                type="button"
                onClick={() =>
                  handleToggleWishlist(
                    activeShade.slug,
                    isArabic ? `ليب جلوس — ${activeShade.name_ar}` : `Lip Gloss — ${activeShade.name_en}`,
                    activeShadePrice
                  )
                }
                aria-label={isArabic ? 'إضافة للمفضلة' : 'Toggle wishlist'}
                className={`w-12 h-12 rounded-full border flex items-center justify-center transition-all cursor-pointer shadow-md ${
                  wishlistSlugs.includes(activeShade.slug)
                    ? 'bg-[#6B0F26] border-[#6B0F26] text-white'
                    : 'bg-white/80 dark:bg-stone-900/70 border-[#B08D57]/40 text-[#6B0F26] dark:text-[#F5B0C2] hover:border-[#6B0F26]'
                }`}
              >
                <Heart size={18} className={wishlistSlugs.includes(activeShade.slug) ? 'fill-current' : ''} />
              </button>
            </div>

            {!activeShadeOutOfStock && getProductTotalStock(activeCatalogProduct) <= 10 && (
              <div className="flex items-center justify-center lg:justify-start gap-2 text-xs font-medium text-[#8B1835] dark:text-[#F5B0C2]">
                <span className="w-2 h-2 rounded-full bg-[#8B1835] dark:bg-[#F5B0C2] animate-pulse" />
                <span>
                  {isArabic
                    ? `متبقي ${getProductTotalStock(activeCatalogProduct)} قطع فقط من درجة ${activeShade.name_ar} — اطلبي الآن`
                    : `Only ${getProductTotalStock(activeCatalogProduct)} left of ${activeShade.name_en} — order soon`}
                </span>
              </div>
            )}
          </div>

          {/* Right Column: 3D Parallax Rotating Bottle Showcase */}
          <div className="lg:col-span-6 flex items-center justify-center relative">
            <LipGloss3DBottle
              activeShadeId={activeShadeId}
              isOpenWand={isOpenWand}
              onToggleOpenWand={() => setIsOpenWand(!isOpenWand)}
              scrollY={scrollY}
              isArabic={isArabic}
            />
          </div>
        </div>
      </section>

      {/* ──────────────────────────────────────────────────────────
          2. THE TRILOGY SPOTLIGHT: THE 3 SHADES DETAILED COMPARISON
      ────────────────────────────────────────────────────────── */}
      <section className="py-24 px-4 sm:px-8 border-t border-[#B08D57]/20 bg-[#FAF4F0] dark:bg-[#150F12]">
        <div className="max-w-7xl mx-auto space-y-16">
          <div className="text-center max-w-2xl mx-auto space-y-3">
            <span className="font-display text-xs tracking-[0.3em] uppercase text-[#B08D57]">
              {isArabic ? 'الطيف اللوني الملكي' : 'The Haute Color Spectrum'}
            </span>
            <h2 className="font-display text-2xl sm:text-4xl uppercase tracking-widest text-[#2B171D] dark:text-[#FBF6EE]">
              {isArabic ? 'ثلاث درجات استثنائية تناسب كل إطلالة' : 'Three Signature Shades'}
            </h2>
            <p className="font-script text-base sm:text-lg text-[#8C4A5A] dark:text-[#DFCA9B] italic">
              {isArabic
                ? 'مستوحاة من الفجر السكندري وورد باريس وليالي الشرق الملكية'
                : 'From sunlit dawn to sovereign midnight allure'}
            </p>
          </div>

          {/* 3 Shade Cards Grid */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
            {LIP_GLOSS_SHADES.map((s, idx) => {
              const isSelected = s.id === activeShadeId;
              return (
                <motion.div
                  key={s.id}
                  whileHover={{ y: -8 }}
                  transition={{ duration: 0.35 }}
                  className={`rounded-3xl p-6 transition-all duration-300 relative flex flex-col justify-between border ${
                    isSelected
                      ? 'bg-white dark:bg-[#1E1518] border-[#B08D57] shadow-xl ring-2 ring-[#B08D57]/30'
                      : 'bg-white/60 dark:bg-[#1A1215] border-[#B08D57]/20 hover:border-[#B08D57]/60 shadow-sm'
                  }`}
                >
                  <div className="space-y-4">
                    {/* Bottle preview */}
                    <div className="relative h-64 w-full rounded-2xl overflow-hidden bg-gradient-to-b from-[#F7ECE7] to-white dark:from-[#21161A] dark:to-[#170F12] flex items-center justify-center">
                      <Image
                        src={s.image_bottle}
                        alt={isArabic ? s.name_ar : s.name_en}
                        fill
                        className="object-cover hover:scale-105 transition-transform duration-500"
                      />
                      <span
                        className="absolute top-3 right-3 w-6 h-6 rounded-full border border-white/80 shadow-md"
                        style={{ backgroundColor: s.hex }}
                      />
                      <span className="absolute bottom-3 left-3 px-3 py-1 rounded-full text-[10px] font-display uppercase tracking-widest backdrop-blur-md bg-white/80 dark:bg-black/70 text-[#2B171D] dark:text-white">
                        {`0${idx + 1}`}
                      </span>
                    </div>

                    {/* Shade Details */}
                    <div>
                      <h3 className="font-display text-lg font-semibold tracking-wide text-[#2B171D] dark:text-[#FBF6EE]">
                        {isArabic ? s.name_ar : s.name_en}
                      </h3>
                      <p className="font-script text-sm text-[#8C4A5A] dark:text-[#DFCA9B] italic">
                        {isArabic ? s.undertone_ar : s.undertone_en}
                      </p>
                    </div>

                    <p className="text-xs font-body text-stone-600 dark:text-stone-300 leading-relaxed">
                      {isArabic ? s.description_ar : s.description_en}
                    </p>

                    <div className="pt-2 flex items-center justify-between text-xs border-t border-[#B08D57]/20">
                      <span className="text-stone-500">{isArabic ? 'اللمعان:' : 'Finish:'}</span>
                      <span className="font-medium text-[#8C4A5A] dark:text-[#DFCA9B]">
                        {isArabic ? s.finish_ar : s.finish_en}
                      </span>
                    </div>
                  </div>

                  {/* Quick Acquire Button */}
                  <div className="pt-6 mt-4 border-t border-[#B08D57]/15 flex items-center justify-between gap-3">
                    {(() => {
                      const shadeProd = catalogProducts.find((p) => p.slug === s.slug);
                      const shadeOut = getProductTotalStock(shadeProd) <= 0;
                      const shadePrice = getLivePrice(shadeProd, 750);
                      const shadeCompareAt = getLiveCompareAt(shadeProd);
                      const shadeSavings = shadeCompareAt && shadeCompareAt > shadePrice ? shadeCompareAt - shadePrice : 0;
                      return (
                        <>
                          <div className="flex flex-col items-start gap-1">
                            <div className="flex items-baseline gap-2 flex-wrap">
                              <span className="font-display text-lg font-semibold text-[#2B171D] dark:text-[#FBF6EE]">
                                <Price amount={shadePrice} />
                              </span>
                              {shadeCompareAt && (
                                <span className="text-xs text-stone-400 line-through decoration-stone-400/80">
                                  <Price amount={shadeCompareAt} />
                                </span>
                              )}
                            </div>
                            {shadeSavings > 0 && (
                              <span className="text-[11px] font-display px-2 py-0.5 rounded-full bg-emerald-600/15 text-emerald-700 dark:text-emerald-300 font-semibold">
                                {isArabic ? (
                                  <>وفر <Price amount={shadeSavings} /></>
                                ) : (
                                  <>Save <Price amount={shadeSavings} /></>
                                )}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() =>
                                handleToggleWishlist(
                                  s.slug,
                                  isArabic ? `ليب جلوس — ${s.name_ar}` : `Lip Gloss — ${s.name_en}`,
                                  shadePrice
                                )
                              }
                              aria-label={isArabic ? 'إضافة للمفضلة' : 'Toggle wishlist'}
                              className={`w-9 h-9 rounded-full border flex items-center justify-center transition-all cursor-pointer ${
                                wishlistSlugs.includes(s.slug)
                                  ? 'bg-[#6B0F26] border-[#6B0F26] text-white'
                                  : 'border-[#B08D57]/40 text-[#6B0F26] dark:text-[#F5B0C2] hover:border-[#6B0F26]'
                              }`}
                            >
                              <Heart size={15} className={wishlistSlugs.includes(s.slug) ? 'fill-current' : ''} />
                            </button>
                            <button
                              type="button"
                              disabled={shadeOut}
                              onClick={() => {
                                setActiveShadeId(s.id);
                                handleAddToCart(s);
                              }}
                              className={`px-5 py-2.5 rounded-full text-xs font-display tracking-widest uppercase text-white shadow-md transition-all flex items-center gap-1.5 shrink-0 ${
                                shadeOut ? 'bg-stone-600 opacity-70 cursor-not-allowed' : 'hover:scale-105 cursor-pointer'
                              }`}
                              style={shadeOut ? undefined : { backgroundColor: s.hex }}
                            >
                              <ShoppingBag size={13} />
                              <span>
                                {shadeOut
                                  ? (isArabic ? 'نفذت الكمية' : 'Out of Stock')
                                  : (isArabic ? 'أضف للسلة' : 'Add to Bag')}
                              </span>
                            </button>
                          </div>
                        </>
                      );
                    })()}
                  </div>
                </motion.div>
              );
            })}
          </div>

          {/* Complete 3-Shade Trio Collector's Box Offer */}
          <div className="rounded-3xl p-8 sm:p-12 bg-gradient-to-r from-[#F6E6E1] via-[#F2D6DC] to-[#E7CBD3] dark:from-[#21161B] dark:via-[#26171E] dark:to-[#2F1B24] border border-[#B08D57]/40 shadow-2xl relative overflow-hidden">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
              <div className="lg:col-span-7 space-y-4 text-center lg:text-start">
                <span className="inline-block px-4 py-1.5 rounded-full bg-[#B67583]/20 border border-[#B67583]/40 text-xs font-display tracking-widest uppercase text-[#8C4A5A] dark:text-[#DFCA9B]">
                  {isArabic ? 'عرض المجموعة الثلاثية الحصري' : 'The Complete Collector’s Trio'}
                </span>
                <h3 className="font-display text-2xl sm:text-4xl uppercase tracking-wider text-[#2B171D] dark:text-[#FBF6EE]">
                  {isArabic ? 'طقم الشفاه الكامل — الدرجات الثلاث في صندوق واحد' : 'The Complete Shade Wardrobe'}
                </h3>
                <p className="text-sm font-body text-stone-700 dark:text-stone-300 leading-relaxed max-w-xl">
                  {isArabic
                    ? 'اقتني المجموعة الثلاثية الكاملة (نود خوخي، داستي روز، وتوتي ملكي) داخل صندوق مخملي فاخر بخصم خاص، لتتألقي بدرجة تناسب كل وقت من اليوم.'
                    : 'Own all three bespoke shades (01 Nude Peach, 02 Dusty Rose, and 03 Deep Berry) presented in the L’VENUS signature velvet presentation box at exclusive privilege pricing.'}
                </p>

                <div className="pt-2 flex flex-wrap items-center justify-center lg:justify-start gap-4">
                  <div className="flex items-baseline gap-2">
                    <span className="font-display text-3xl font-bold text-[#8C4A5A] dark:text-[#DFCA9B]">
                      <Price amount={trioPrice} />
                    </span>
                    {trioCompareAt && (
                      <span className="text-sm text-stone-500 line-through">
                        <Price amount={trioCompareAt} />
                      </span>
                    )}
                    {trioSavings > 0 && (
                      <span className="text-xs font-display px-2 py-0.5 rounded bg-green-800/10 text-green-700 dark:text-green-300">
                        {isArabic ? (
                          <>وفر <Price amount={trioSavings} /></>
                        ) : (
                          <>Save <Price amount={trioSavings} /></>
                        )}
                      </span>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={trioOutOfStock}
                    onClick={() => handleAddToCart(activeShade, true)}
                    className={`px-8 py-3.5 rounded-full font-display text-xs uppercase tracking-[0.25em] shadow-xl transition-colors flex items-center gap-2 ${
                      trioOutOfStock
                        ? 'bg-stone-600 text-white opacity-70 cursor-not-allowed'
                        : 'bg-[#2B171D] dark:bg-[#FBF6EE] text-[#FBF6EE] dark:text-[#2B171D] hover:bg-[#8C4A5A] dark:hover:bg-[#E8A5B2] cursor-pointer'
                    }`}
                  >
                    <ShoppingBag size={15} />
                    <span>
                      {trioOutOfStock
                        ? (isArabic ? 'نفذت الكمية' : 'Out of Stock')
                        : (isArabic ? 'اقتناء المجموعة الثلاثية' : 'Acquire The Trio Set')}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      handleToggleWishlist(
                        'elixir-levres-satine',
                        isArabic ? 'مجموعة الليب جلوس الثلاثية الكاملة' : 'L’VENUS Lip Gloss Trio Set',
                        trioPrice
                      )
                    }
                    aria-label={isArabic ? 'إضافة المجموعة للمفضلة' : 'Toggle trio wishlist'}
                    className={`w-12 h-12 rounded-full border flex items-center justify-center transition-all cursor-pointer shadow-md ${
                      wishlistSlugs.includes('elixir-levres-satine')
                        ? 'bg-[#6B0F26] border-[#6B0F26] text-white'
                        : 'bg-white/80 dark:bg-stone-900/70 border-[#B08D57]/40 text-[#6B0F26] dark:text-[#F5B0C2] hover:border-[#6B0F26]'
                    }`}
                  >
                    <Heart size={18} className={wishlistSlugs.includes('elixir-levres-satine') ? 'fill-current' : ''} />
                  </button>
                </div>
              </div>

              <div className="lg:col-span-5 relative h-72 sm:h-80 w-full rounded-2xl overflow-hidden">
                <Image
                  src="/images/lipgloss/shade-collection-trio.jpg"
                  alt="L’VENUS Lip Gloss Trio Collection"
                  fill
                  className="object-cover rounded-2xl shadow-lg hover:scale-105 transition-transform duration-700"
                />
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ──────────────────────────────────────────────────────────
          3. REAL ON-SKIN SWATCH GALLERY (AUTHENTIC HAND PHOTO)
      ────────────────────────────────────────────────────────── */}
      <section className="py-20 px-4 sm:px-8 border-t border-[#B08D57]/20 bg-[#FCF8F5] dark:bg-[#120D0F]">
        <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
          <div className="lg:col-span-6 relative h-[380px] sm:h-[460px] w-full rounded-3xl overflow-hidden shadow-2xl border border-[#B08D57]/30">
            <Image
              src="/images/lipgloss/shade-collection-swatches.jpg"
              alt="L’VENUS Shade Collection Swatches on Skin"
              fill
              className="object-cover hover:scale-105 transition-transform duration-700"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent flex items-end p-6">
              <span className="text-white text-xs font-display tracking-widest uppercase">
                {isArabic ? 'سواتشات حقيقية على البشرة — إضاءة طبيعية' : 'Real Skin Swatches · Daylight Radiance'}
              </span>
            </div>
          </div>

          <div className="lg:col-span-6 space-y-6">
            <span className="font-display text-xs tracking-[0.3em] uppercase text-[#B08D57]">
              {isArabic ? 'نقاء الصبغة وانعكاس الضوء' : 'Pigment Purity & Light Reflection'}
            </span>
            <h2 className="font-display text-3xl sm:text-4xl uppercase tracking-widest text-[#2B171D] dark:text-[#FBF6EE]">
              {isArabic ? 'لون شفاف متألق لا يثقل الشفاه' : 'Cushion Radiance on Every Skin Tone'}
            </h2>
            <p className="font-body text-sm sm:text-base text-stone-600 dark:text-stone-300 leading-relaxed">
              {isArabic
                ? 'تم ضبط كثافة الصبغة النباتية بعناية لتمنحك لوناً ساتانياً صافياً يبرز جمال شفتيك الطبيعي دون أن يخفيه، مع لمعان زجاجي عاكس يعطي إيحاء بامتلاء طبيعي فوري يدوم لساعات.'
                : 'Engineered with micronized botanical pigments that adapt harmoniously to your natural lip tone. Delivers transparent buildable coverage with zero tackiness, high-lacquer mirror shine, and cushion comfort.'}
            </p>

            <div className="space-y-4 pt-2">
              <div className="flex items-center gap-3">
                <span className="w-5 h-5 rounded-full flex items-center justify-center bg-[#D49678] text-white text-[10px] font-bold">
                  1
                </span>
                <div>
                  <h4 className="text-xs font-display font-semibold uppercase text-[#2B171D] dark:text-[#FBF6EE]">
                    {isArabic ? '٠١ نود خوخي دافئ (Nude Peach)' : '01 Nude Peach — Warm Honey Glow'}
                  </h4>
                  <p className="text-xs text-stone-500">
                    {isArabic ? 'إشراقة يومية طبيعية منعشة' : 'Natural daytime effortless polish'}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-3">
                <span className="w-5 h-5 rounded-full flex items-center justify-center bg-[#B67583] text-white text-[10px] font-bold">
                  2
                </span>
                <div>
                  <h4 className="text-xs font-display font-semibold uppercase text-[#2B171D] dark:text-[#FBF6EE]">
                    {isArabic ? '٠٢ داستي روز (Dusty Rose)' : '02 Dusty Rose — The Iconic Parisian Mauve'}
                  </h4>
                  <p className="text-xs text-stone-500">
                    {isArabic ? 'الدرجة الأكثر طلباً التي تليق بكل المناسبات' : 'The universally flattering signature'}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-3">
                <span className="w-5 h-5 rounded-full flex items-center justify-center bg-[#783B4B] text-white text-[10px] font-bold">
                  3
                </span>
                <div>
                  <h4 className="text-xs font-display font-semibold uppercase text-[#2B171D] dark:text-[#FBF6EE]">
                    {isArabic ? '٠٣ توتي ملكي (Deep Berry)' : '03 Deep Berry — Sovereign Velvet Depth'}
                  </h4>
                  <p className="text-xs text-stone-500">
                    {isArabic ? 'عمق مسائي ساحر يفيض بالجاذبية' : 'Dramatic evening allure & juicy cushion'}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ──────────────────────────────────────────────────────────
          4. BOTANICAL ALCHEMY: INGREDIENTS & SENSORY RITUAL
      ────────────────────────────────────────────────────────── */}
      <section className="py-20 px-4 sm:px-8 border-t border-[#B08D57]/20 bg-[#FAF1ED] dark:bg-[#181114]">
        <div className="max-w-7xl mx-auto space-y-12">
          <div className="text-center max-w-xl mx-auto space-y-2">
            <span className="font-display text-xs tracking-[0.3em] uppercase text-[#B08D57]">
              {isArabic ? 'الخيمياء النباتية الصافية' : 'Botanical Alchemy'}
            </span>
            <h2 className="font-display text-2xl sm:text-3xl uppercase tracking-widest text-[#2B171D] dark:text-[#FBF6EE]">
              {isArabic ? 'أربعة مكونات نقية لعناية خلوية فائقة' : 'Cellular Radiance Actives'}
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            <div className="p-6 rounded-2xl bg-white/80 dark:bg-stone-900/60 border border-[#B08D57]/20 space-y-3">
              <Droplets className="text-[#B67583]" size={24} />
              <h4 className="font-display text-sm font-semibold uppercase text-[#2B171D] dark:text-[#FBF6EE]">
                {isArabic ? 'الورد الدمشقي السكندري' : 'Damask Rose Absolute'}
              </h4>
              <p className="text-xs font-body text-stone-600 dark:text-stone-300 leading-relaxed">
                {isArabic
                  ? 'مقطر على البارد لتهدئة الشفاه وتغذيتها ومنحها شذى طبيعياً منعشاً.'
                  : 'Cold-distilled for antioxidant defense and soothing petal-soft nourishment.'}
              </p>
            </div>

            <div className="p-6 rounded-2xl bg-white/80 dark:bg-stone-900/60 border border-[#B08D57]/20 space-y-3">
              <Sparkles className="text-[#D49678]" size={24} />
              <h4 className="font-display text-sm font-semibold uppercase text-[#2B171D] dark:text-[#FBF6EE]">
                {isArabic ? 'زيت بذور بلح الصحراء' : 'Desert Date Seed Nectar'}
              </h4>
              <p className="text-xs font-body text-stone-600 dark:text-stone-300 leading-relaxed">
                {isArabic
                  ? 'إكسير مصري عريق غني بالأحماض الدهنية الأساسية لترميم حاجز الشفاه.'
                  : 'Ancient Egyptian botanical elixir packed with omegas to seal in deep moisture.'}
              </p>
            </div>

            <div className="p-6 rounded-2xl bg-white/80 dark:bg-stone-900/60 border border-[#B08D57]/20 space-y-3">
              <Layers className="text-[#8C4A5A]" size={24} />
              <h4 className="font-display text-sm font-semibold uppercase text-[#2B171D] dark:text-[#FBF6EE]">
                {isArabic ? 'حمض الهيالورونيك النباتي' : 'Botanical Hyaluronic Acid'}
              </h4>
              <p className="text-xs font-body text-stone-600 dark:text-stone-300 leading-relaxed">
                {isArabic
                  ? 'يجذب الرطوبة داخل أنسجة الشفاه ليمنحها امتلاءً زجاجياً ونعومة تدوم.'
                  : 'Micro-spheres that draw moisture deep to visibly plump and smooth fine lines.'}
              </p>
            </div>

            <div className="p-6 rounded-2xl bg-white/80 dark:bg-stone-900/60 border border-[#B08D57]/20 space-y-3">
              <ShieldCheck className="text-[#B08D57]" size={24} />
              <h4 className="font-display text-sm font-semibold uppercase text-[#2B171D] dark:text-[#FBF6EE]">
                {isArabic ? 'سكوالين الحرير وفيتامين E' : 'Silk Squalane & Vitamin E'}
              </h4>
              <p className="text-xs font-body text-stone-600 dark:text-stone-300 leading-relaxed">
                {isArabic
                  ? 'يمنح اللمعان الزجاجي الخفيف دون أي إحساس بالالتصاق أو الثقل.'
                  : 'Delivers high-refractive glass shine with 100% weightless non-sticky comfort.'}
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* ──────────────────────────────────────────────────────────
          5. REVIEWS & ATELIER EXPERIENCES (LIVE + MARQUEE)
      ────────────────────────────────────────────────────────── */}
      <section className="py-16 px-4 sm:px-8 border-t border-[#B08D57]/20 bg-[#FCF8F5] dark:bg-[#120D0F]">
        <div className="max-w-5xl mx-auto">
          <ProductReviewsSection
            productSlug={activeShade.slug}
            productId={activeCatalogProduct?.id}
            productName={isArabic ? activeShade.name_ar : activeShade.name_en}
            initialReviews={activeCatalogProduct?.reviews || []}
            isArabic={isArabic}
            variant="lipgloss"
            onProductUpdated={(updated) => {
              setCatalogProducts((prev) =>
                prev.map((p) => (p.slug === updated.slug ? updated : p))
              );
            }}
          />
        </div>
      </section>

      {/* ──────────────────────────────────────────────────────────
          6. DISCOVER THE ATELIER FOOTER CTA
      ────────────────────────────────────────────────────────── */}
      <section className="py-20 px-4 text-center border-t border-[#B08D57]/20 bg-[#F6ECE7] dark:bg-[#171013]">
        <div className="max-w-xl mx-auto space-y-4">
          <span className="font-display text-xs tracking-widest3 uppercase text-[#B08D57]">
            {isArabic ? 'مجموعة الليب جلوس — دار لافينوس' : 'Maison L’VENUS Lip Gloss'}
          </span>
          <h3 className="font-display text-2xl sm:text-3xl uppercase tracking-widest text-[#2B171D] dark:text-[#FBF6EE]">
            {isArabic ? 'استكشفي عطور الدار الملكية' : 'Harmonize With Haute Parfumerie'}
          </h3>
          <p className="font-script text-base text-[#8C4A5A] dark:text-[#DFCA9B] italic">
            {isArabic
              ? 'كمّلي إطلالتك مع برفانات لافينوس المميزة'
              : 'Pair your lip radiance with our canonical Extraits de Parfum'}
          </p>
          <div className="pt-2 pb-16 lg:pb-0">
            <Link
              href={isArabic ? '/ar/shop' : '/shop'}
              className="inline-flex items-center gap-2 px-8 py-3.5 rounded-full bg-[#2B171D] text-white hover:bg-[#8C4A5A] font-display text-xs uppercase tracking-widest transition-colors"
            >
              <span>{isArabic ? 'تصفح كافة العطور' : 'Discover Perfume Vault'}</span>
              <ArrowRight size={14} className={isArabic ? 'rotate-180' : ''} />
            </Link>
          </div>
        </div>
      </section>

      {/* Mobile Sticky 1-Tap Buy Bar (appears after scrolling past hero) */}
      {scrollY > 360 && (
        <div
          dir={isArabic ? 'rtl' : 'ltr'}
          className="fixed bottom-0 inset-x-0 z-40 lg:hidden px-4 py-3 bg-[#FBF6EE]/95 dark:bg-[#14100E]/95 backdrop-blur-xl border-t border-[#B08D57]/35 shadow-2xl flex items-center justify-between gap-3"
        >
          <div className="min-w-0">
            <span className="text-[11px] font-display text-[#2B171D] dark:text-[#FBF6EE] block truncate">
              {isArabic ? `ليب جلوس — ${activeShade.name_ar}` : `Lip Gloss — ${activeShade.name_en}`}
            </span>
            <span className="text-xs font-semibold text-[#6B0F26] dark:text-[#DFCA9B]">
              <Price amount={activeShadePrice} />
            </span>
          </div>
          <button
            type="button"
            disabled={activeShadeOutOfStock}
            onClick={() => handleAddToCart(activeShade)}
            className="px-5 py-3 rounded-full text-white text-xs font-display uppercase tracking-wider flex items-center gap-2 shadow-lg shrink-0 disabled:opacity-50 cursor-pointer"
            style={activeShadeOutOfStock ? { backgroundColor: '#57534e' } : { backgroundColor: activeShade.hex }}
          >
            <ShoppingBag size={14} />
            <span>
              {activeShadeOutOfStock
                ? isArabic ? 'نفذت الكمية' : 'Sold Out'
                : isArabic ? 'أضف للحقيبة' : 'Add to Bag'}
            </span>
          </button>
        </div>
      )}
    </div>
  );
}
