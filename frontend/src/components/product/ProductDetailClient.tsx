'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Heart,
  Plus,
  Minus,
  Check,
  ChevronDown,
  ShoppingBag,
  Share2,
  Bell,
} from 'lucide-react';
import { getPerfumeBySlug, getOtherPerfumes, PERFUMES, PerfumeData } from '@/lib/catalog';
import { ArchFrame } from '@/components/ui/ArchFrame';
import { StarRating } from '@/components/ui/StarRating';
import { Badge } from '@/components/ui/Badge';
import { SizeSelector } from '@/components/product/SizeSelector';
import { NotesPyramid } from '@/components/product/NotesPyramid';
import { PerformanceMeter } from '@/components/product/PerformanceMeter';
import { CalloutDot } from '@/components/product/CalloutDot';
import { GiftOption } from '@/components/product/GiftOption';
import { BotanicalPattern } from '@/components/ui/BotanicalPattern';
import { ProductCard } from '@/components/product/ProductCard';
import { useCartStore } from '@/store/cartStore';
import { useUIStore } from '@/store/uiStore';
import { useWishlistStore } from '@/store/wishlistStore';
import { trackCommerceEvent } from '@/lib/analytics';
import { WaitingListModal } from '@/components/product/WaitingListModal';
import { Price } from '@/components/ui/Price';
import { ProductReviewsSection } from '@/components/product/ProductReviewsSection';
import LipGlossCatalogPage from '@/app/[locale]/lip-gloss/page';

interface ProductDetailClientProps {
  slug: string;
  locale: string;
  initialProduct?: PerfumeData | null;
}

export function ProductDetailClient({
  slug,
  locale,
  initialProduct,
}: ProductDetailClientProps) {
  const isArabic = locale === 'ar';

  if (slug === 'elixir-levres-satine' || slug.startsWith('lip-gloss')) {
    return <LipGlossCatalogPage params={Promise.resolve({ slug, locale })} />;
  }

  const [perfume, setPerfume] = useState<PerfumeData>(
    () => initialProduct || PERFUMES.find((p) => p.slug === slug) || PERFUMES[0]
  );
  const otherPerfumes = getOtherPerfumes(perfume.slug);

  const [selectedVariantId, setSelectedVariantId] = useState<number>(
    perfume.variants?.find((v) => v.is_default)?.id || perfume.variants?.[0]?.id || 1
  );
  const [selectedImage, setSelectedImage] = useState<string>(perfume.images.bottle);
  const [quantity, setQuantity] = useState<number>(1);
  const [copiedShare, setCopiedShare] = useState<boolean>(false);
  const [showStickyBar, setShowStickyBar] = useState<boolean>(false);
  const [activeAccordion, setActiveAccordion] = useState<string | null>('story');
  const [giftBox, setGiftBox] = useState<{ enabled: boolean; note: string }>({
    enabled: false,
    note: '',
  });
  const [isWaitlistOpen, setIsWaitlistOpen] = useState(false);

  const { addItem } = useCartStore();
  const { openCart } = useUIStore();
  const isLiked = useWishlistStore((s) => s.hasItem(perfume.slug));
  const toggleWishlist = useWishlistStore((s) => s.toggleItem);

  const selectedVariant =
    perfume.variants?.find((v) => v.id === selectedVariantId) ||
    perfume.variants?.[0] || { id: 1, price: 0, size_ml: 50, stock: 0, compare_at_price: null, sku: '', is_default: true };

  const totalVariantPrice = selectedVariant.price * quantity + (giftBox.enabled ? 150 : 0);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      window.scrollTo(0, 0);
    }

    trackCommerceEvent('ViewContent', {
      content_ids: [perfume.slug],
      content_name: isArabic ? perfume.name_ar : perfume.name_en,
      content_category: perfume.category_slug || 'parfums',
      value: selectedVariant.price,
      currency: 'EGP',
    });

    const sync = () => {
      const latest = getPerfumeBySlug(slug);
      if (latest) {
        setPerfume(latest);
        if (latest.images?.bottle) {
          setSelectedImage(latest.images.bottle);
        }
        const defVariant = latest.variants?.find((v) => v.is_default)?.id || latest.variants?.[0]?.id;
        if (defVariant) setSelectedVariantId(defVariant);
      }
    };

    if (!initialProduct) {
      sync();
    }

    fetch(`/api/v1/products/${slug}`, { cache: 'no-store' })
      .then((res) => (res.status === 404 ? null : res.json()))
      .then((json) => {
        if (json?.data && json.data.is_hidden !== true) {
          setPerfume(json.data);
          if (json.data.images?.bottle) setSelectedImage(json.data.images.bottle);
          const defVar = json.data.variants?.find((v: any) => v.is_default) || json.data.variants?.[0];
          if (defVar?.id) setSelectedVariantId(defVar.id);
        }
      })
      .catch(() => {});

    window.addEventListener('lv_catalog_updated', sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener('lv_catalog_updated', sync);
      window.removeEventListener('storage', sync);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug]);

  useEffect(() => {
    const handleScroll = () => {
      const cta = document.getElementById('main-add-to-cart-button');
      if (cta) {
        const rect = cta.getBoundingClientRect();
        setShowStickyBar(rect.bottom < 0);
      }
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  const handleAddToCart = () => {
    const cartProduct: any = {
      id: perfume.id,
      slug: perfume.slug,
      name_en: perfume.name_en,
      name_ar: perfume.name_ar,
      images: [
        {
          id: 1,
          product_id: perfume.id,
          url: perfume.images.bottle,
          alt_en: perfume.name_en,
          alt_ar: perfume.name_ar,
          sort_order: 1,
        },
      ],
      variants: perfume.variants,
    };
    addItem(cartProduct, selectedVariant, quantity);
    trackCommerceEvent('AddToCart', {
      content_ids: [perfume.slug],
      content_name: isArabic ? perfume.name_ar : perfume.name_en,
      value: selectedVariant.price * quantity,
      currency: 'EGP',
      quantity,
    });
    openCart();
  };

  const handleToggleWishlist = () => {
    const added = toggleWishlist(perfume.slug);
    if (added) {
      trackCommerceEvent('AddToWishlist', {
        content_ids: [perfume.slug],
        content_name: isArabic ? perfume.name_ar : perfume.name_en,
        value: selectedVariant.price,
        currency: 'EGP',
      });
    }
  };

  const handleShare = async () => {
    if (typeof window === 'undefined') return;
    const url = window.location.href;
    const title = isArabic ? `${perfume.name_ar} — L’VENUS` : `${perfume.name_en} — L’VENUS`;
    if (navigator.share) {
      try {
        await navigator.share({ title, text: isArabic ? perfume.tagline_ar : perfume.tagline_en, url });
        return;
      } catch {}
    }
    try {
      await navigator.clipboard.writeText(url);
      setCopiedShare(true);
      setTimeout(() => setCopiedShare(false), 2500);
    } catch {}
  };

  const accordions = [
    {
      id: 'story',
      title: isArabic ? 'حكاية العطر الخيميائية' : 'The Alchemical Story',
      content: isArabic ? perfume.story_ar : perfume.story_en,
    },
    {
      id: 'wear',
      title: isArabic ? 'طقوس الاستخدام والارتداء' : 'How to Wear & Ritual',
      content: isArabic
        ? 'بفضل تركيز خلاصة العطر (Extrait de Parfum)، تكفي لمسة واحدة أو اثنتان فقط على مواضع النبض: خلف العنق، معصم اليد، وفوق الترقوة. يندمج العطر بشكل فريد مع حرارة بشرتك الطبيعية ليترك أثراً ملكياً يدوم أياماً.'
        : 'Extrait de Parfum requires only one to two measured applications upon high-pulse sanctuaries: the nape of the neck, wrist hollows, and collarbone hollows. For an unforgettable aura, mist lightly onto silk scarves or cashmere linings. Macerates uniquely with your natural skin warmth.',
    },
    {
      id: 'ingredients',
      title: isArabic ? 'المكونات النبيلة والنقاء' : 'Noble Ingredients & Extraction',
      content: isArabic
        ? 'زيوت عطرية نقية بتركيز ٣٢٪ إلى ٣٨٪، كحول عضوي خاص بالعطور، ومستخلصات زهرية وبحرية وصموغ طبيعية عتيقة. خالٍ تماماً من البارابين والمواد الكيميائية الضارة.'
        : '32%–38% pure perfume oils, organic perfumers alcohol, cold-pressed botanical essences, and sustainably aged natural resins. Free of parabens, phthalates, synthetic colorants, or animal cruelty. Hand-bottled and sealed in our Le Caire / Paris ateliers.',
    },
    {
      id: 'shipping',
      title: isArabic ? 'الشحن والتوصيل والاسترجاع' : 'Shipping, Delivery & Returns',
      content: isArabic
        ? 'توصيل فاخر لجميع محافظات مصر خلال ١ إلى ٣ أيام عمل عبر شحن مبرد ومحكم. يتضمن كل طلب عينة استكشافية مجانية سعة ٢ مل من مستخلص آخر.'
        : 'Hand-delivered across Egypt within 1–3 business days via temperature-controlled courier. Each order includes a complimentary 2ml discovery vial of another Extrait. Returnable within 14 days in unopened, wax-sealed packaging.',
    },
  ];

  const avgRating =
    perfume.reviews && perfume.reviews.length > 0
      ? Number(
          (
            perfume.reviews.reduce((acc, r) => acc + (Number(r.rating) || 5), 0) /
            perfume.reviews.length
          ).toFixed(1)
        )
      : 5.0;

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: isArabic ? perfume.name_ar : perfume.name_en,
    description: isArabic ? perfume.story_ar : perfume.story_en,
    image: perfume.images.bottle,
    sku: selectedVariant.sku || perfume.slug,
    brand: { '@type': 'Brand', name: 'L’VENUS' },
    aggregateRating: {
      '@type': 'AggregateRating',
      ratingValue: avgRating,
      reviewCount: Math.max(1, perfume.reviews?.length || 5),
    },
    offers: {
      '@type': 'Offer',
      priceCurrency: 'EGP',
      price: selectedVariant.price,
      availability:
        (selectedVariant.stock ?? 0) > 0
          ? 'https://schema.org/InStock'
          : 'https://schema.org/OutOfStock',
    },
  };

  return (
    <div className="relative min-h-screen bg-[#FBF6EE] dark:bg-[#17040A] text-[#14110F] dark:text-[#FBF6EE] pt-28 sm:pt-36 pb-24 overflow-hidden transition-colors duration-300">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <BotanicalPattern opacity={0.04} />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10">
        {/* Breadcrumb */}
        <div className="flex items-center gap-2 font-display text-xs uppercase tracking-widest text-[#3A332D]/60 dark:text-[#DFCA9B]/70 mb-10">
          <Link href={isArabic ? '/ar' : '/'} className="hover:text-[#6B0F26] dark:hover:text-[#DFCA9B] transition-colors">
            {isArabic ? 'الرئيسية' : 'Maison'}
          </Link>
          <span>/</span>
          <Link href={isArabic ? '/ar/shop' : '/shop'} className="hover:text-[#6B0F26] dark:hover:text-[#DFCA9B] transition-colors">
            {isArabic ? 'المجموعة' : 'Collection'}
          </Link>
          <span>/</span>
          <span className="text-[#14110F] dark:text-[#FBF6EE] font-semibold">
            {isArabic ? perfume.name_ar : perfume.name_en}
          </span>
        </div>

        {/* 2-Column Product Layout */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-16 items-start">
          {/* LEFT COLUMN: Sticky Gallery & Callout Dots */}
          <div className="lg:col-span-6 lg:sticky lg:top-28 space-y-6">
            <div className="relative aspect-[4/5] w-full rounded-3xl bg-[#F2E6D5] dark:bg-[#260711] border border-[#B08D57]/30 shadow-xl overflow-hidden flex items-center justify-center p-6 sm:p-10">
              <ArchFrame className="w-full h-full" bgColor="bg-[#FAF6ED] dark:bg-[#1C1613]">
                <motion.div
                  key={selectedImage}
                  initial={{ opacity: 0, scale: 0.96 }}
                  animate={{ opacity: 1, scale: 1, y: [-4, 6, -4] }}
                  transition={{
                    opacity: { duration: 0.35 },
                    scale: { duration: 0.35 },
                    y: { duration: 7, repeat: Infinity, ease: 'easeInOut' },
                  }}
                  className="relative w-full h-full flex items-center justify-center"
                >
                  <img
                    src={selectedImage}
                    alt={isArabic ? perfume.name_ar : perfume.name_en}
                    className="max-h-[85%] max-w-[85%] object-contain filter drop-shadow-[0_22px_40px_rgba(20,17,15,0.25)] select-none transition-all duration-300"
                  />
                </motion.div>
              </ArchFrame>

              <CalloutDot
                topPercent={20}
                leftPercent={50}
                label={isArabic ? 'غطاء الجوز المنحوت' : 'Carved Cap'}
                detail={isArabic ? perfume.callout_cap.ar : perfume.callout_cap.en}
                lineDirection="right"
                lineWidth={70}
              />
              <CalloutDot
                topPercent={42}
                leftPercent={36}
                label={isArabic ? 'القمة العطرية' : 'Extraction'}
                detail={isArabic ? perfume.callout_top.ar : perfume.callout_top.en}
                lineDirection="left"
                lineWidth={60}
              />
              <CalloutDot
                topPercent={70}
                leftPercent={58}
                label={isArabic ? 'ختم فينوس البرغندي' : 'Venus Seal'}
                detail={isArabic ? perfume.callout_seal.ar : perfume.callout_seal.en}
                lineDirection="right"
                lineWidth={65}
              />
            </div>

            {(() => {
              const rawThumbs = [
                { url: perfume.images.bottle, label: isArabic ? 'القارورة' : 'Bottle' },
                { url: perfume.images.hero, label: isArabic ? 'الصورة الكلية' : 'Editorial' },
                { url: perfume.images.box, label: isArabic ? 'الصندوق' : 'Coffret' },
                { url: perfume.images.texture, label: isArabic ? 'الهوية' : 'Identity' },
              ];
              const seen = new Set<string>();
              const uniqueThumbs = rawThumbs.filter((img) => {
                if (!img.url || seen.has(img.url)) return false;
                seen.add(img.url);
                return true;
              });
              const colsClass =
                uniqueThumbs.length <= 2
                  ? 'grid-cols-2 max-w-xs'
                  : uniqueThumbs.length === 3
                  ? 'grid-cols-3'
                  : 'grid-cols-4';
              return (
                <div className={`grid ${colsClass} gap-3 pt-2`}>
                  {uniqueThumbs.map((img, i) => (
                    <button
                      key={`${img.url}-${i}`}
                      type="button"
                      onClick={() => setSelectedImage(img.url)}
                      className={`relative h-20 sm:h-24 rounded-xl overflow-hidden border-2 transition-all duration-300 cursor-pointer bg-white/50 dark:bg-[#260711] p-1 flex items-center justify-center group ${
                        selectedImage === img.url
                          ? 'border-[#B08D57] shadow-lg ring-2 ring-[#B08D57]/40 scale-105'
                          : 'border-[#B08D57]/25 dark:border-[#B08D57]/30 opacity-70 hover:opacity-100 hover:border-[#B08D57]/60'
                      }`}
                    >
                      <img
                        src={img.url}
                        alt={img.label}
                        className="w-full h-full object-contain group-hover:scale-105 transition-transform duration-300"
                      />
                      <span className="absolute bottom-1 inset-x-0 text-[9px] font-display uppercase tracking-wider text-center bg-black/70 text-[#FBF6EE] py-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
                        {img.label}
                      </span>
                    </button>
                  ))}
                </div>
              );
            })()}
          </div>

          {/* RIGHT COLUMN: Scrolling Information & Actions */}
          <div className="lg:col-span-6 space-y-8">
            <div className="space-y-3 border-b border-[#B08D57]/20 pb-6">
              <div className="flex items-center justify-between">
                <Badge variant="gold">{isArabic ? perfume.family_ar : perfume.family_en}</Badge>
                <div className="flex items-center gap-2">
                  <StarRating rating={avgRating} count={perfume.reviews?.length || 0} />
                  <button
                    type="button"
                    onClick={handleShare}
                    className="p-2 rounded-full hover:bg-[#F2E6D5] dark:hover:bg-[#1C1613] text-[#14110F] dark:text-[#FBF6EE] transition-colors cursor-pointer"
                    aria-label={isArabic ? 'مشاركة العطر' : 'Share creation'}
                    title={copiedShare ? (isArabic ? 'تم نسخ الرابط!' : 'Link copied!') : isArabic ? 'مشاركة الرابط' : 'Share link'}
                  >
                    {copiedShare ? <Check size={17} className="text-emerald-600" /> : <Share2 size={17} />}
                  </button>
                  <button
                    type="button"
                    onClick={handleToggleWishlist}
                    className="p-2 rounded-full hover:bg-[#F2E6D5] dark:hover:bg-[#1C1613] text-[#14110F] dark:text-[#FBF6EE] transition-colors cursor-pointer"
                    aria-label="Wishlist"
                  >
                    <Heart size={18} className={isLiked ? 'fill-[#6B0F26] text-[#6B0F26]' : ''} />
                  </button>
                </div>
              </div>

              <h1
                className="text-4xl sm:text-5xl uppercase tracking-wider text-[#14110F] dark:text-[#FBF6EE] font-light leading-tight"
                style={{ fontFamily: isArabic ? "'Noto Naskh Arabic', serif" : "'Cormorant Garamond', Georgia, serif" }}
              >
                {isArabic ? perfume.name_ar : perfume.name_en}
              </h1>

              <p
                className="text-xl sm:text-2xl text-[#8C6E3D] dark:text-[#DFCA9B] italic"
                style={{ fontFamily: isArabic ? "'Amiri', serif" : "'Pinyon Script', cursive" }}
              >
                {isArabic ? perfume.tagline_ar : perfume.tagline_en}
              </p>

              <div className="flex items-baseline gap-3 pt-3">
                <Price
                  amount={totalVariantPrice}
                  className="font-display text-4xl sm:text-5xl font-light text-[#14110F] dark:text-[#FBF6EE]"
                />
                {selectedVariant.compare_at_price && (
                  <span className="text-sm line-through text-[#3A332D]/40 dark:text-[#FBF6EE]/40 font-mono">
                    <Price amount={selectedVariant.compare_at_price} />
                  </span>
                )}
              </div>
            </div>

            <div>
              <SizeSelector
                variants={perfume.variants}
                selectedVariantId={selectedVariantId}
                onSelect={(id) => {
                  setSelectedVariantId(id);
                  setSelectedImage(perfume.images.bottle);
                }}
                isArabic={isArabic}
              />
            </div>

            <div className="space-y-4">
              <div className="flex items-center gap-4">
                <div className="flex items-center border border-[#14110F]/20 dark:border-[#B08D57]/30 rounded-full px-4 py-2.5 bg-[#F2E6D5]/50 dark:bg-[#260711]">
                  <button
                    type="button"
                    onClick={() => setQuantity(Math.max(1, quantity - 1))}
                    className="text-[#14110F] dark:text-[#FBF6EE] hover:text-[#6B0F26] dark:hover:text-[#B08D57] p-1 cursor-pointer"
                    aria-label="Decrease"
                  >
                    <Minus size={14} />
                  </button>
                  <span className="mx-4 font-display text-sm font-semibold min-w-[20px] text-center text-[#14110F] dark:text-[#FBF6EE]">
                    {quantity}
                  </span>
                  <button
                    type="button"
                    onClick={() => setQuantity(quantity + 1)}
                    className="text-[#14110F] dark:text-[#FBF6EE] hover:text-[#6B0F26] dark:hover:text-[#B08D57] p-1 cursor-pointer"
                    aria-label="Increase"
                  >
                    <Plus size={14} />
                  </button>
                </div>

                {selectedVariant.stock === 0 ? (
                  <button
                    type="button"
                    onClick={() => setIsWaitlistOpen(true)}
                    className="flex-1 py-4 px-6 rounded-full bg-[#8B1835] hover:bg-[#6B0F26] text-[#FBF6EE] font-display text-xs uppercase tracking-[0.2em] transition-all duration-300 flex items-center justify-center gap-2.5 shadow-xl border border-[#B08D57]/60 cursor-pointer"
                  >
                    <Bell size={16} />
                    <span>{isArabic ? 'حجز أولوية — الدفعة القادمة' : 'Sold Out — Join Private Waitlist'}</span>
                  </button>
                ) : (
                  <button
                    id="main-add-to-cart-button"
                    type="button"
                    onClick={handleAddToCart}
                    className="flex-1 py-4 px-8 rounded-full bg-[#14110F] dark:bg-[#1C1613] hover:bg-[#6B0F26] dark:hover:bg-[#8B1835] text-[#FBF6EE] font-display text-xs uppercase tracking-[0.25em] transition-all duration-400 flex items-center justify-center gap-3 shadow-xl border border-[#B08D57]/40 cursor-pointer group hover:scale-[1.02]"
                  >
                    <ShoppingBag size={16} />
                    <span>
                      {isArabic ? 'أضف للحقيبة — ' : 'Acquire Extrait — '}
                      <Price amount={totalVariantPrice} />
                    </span>
                  </button>
                )}
              </div>

              {(selectedVariant.stock ?? 0) > 0 && (selectedVariant.stock ?? 0) <= 10 && (
                <div className="flex items-center justify-center sm:justify-start gap-2 text-xs font-medium text-[#8B1835] dark:text-[#F5B0C2] pt-1">
                  <span className="w-2 h-2 rounded-full bg-[#8B1835] dark:bg-[#F5B0C2] animate-pulse" />
                  <span>
                    {isArabic
                      ? `متبقي ${selectedVariant.stock} قطع فقط في المخزون الحالي — اطلب الآن قبل النفاد`
                      : `Only ${selectedVariant.stock} left in stock — order soon`}
                  </span>
                </div>
              )}

              <div className="flex items-center justify-center gap-2 text-xs text-[#8C6E3D] pt-1 font-sans">
                <Check size={14} className="text-[#6B0F26]" />
                <span>
                  {isArabic
                    ? 'شحن مجاني ومؤمن لجميع المحافظات عند الطلب بمبلغ ٢٥٠٠ ج.م فأكثر'
                    : 'Complimentary white-glove delivery across Egypt on orders above 2,500 EGP'}
                </span>
              </div>
            </div>

            <GiftOption
              enabled={giftBox.enabled}
              note={giftBox.note}
              onChange={(enabled, note) => setGiftBox({ enabled, note })}
              isArabic={isArabic}
            />

            <div className="pt-4 border-t border-[#B08D57]/20">
              <NotesPyramid
                topNotes={isArabic ? perfume.top_notes_ar : perfume.top_notes_en}
                heartNotes={isArabic ? perfume.heart_notes_ar : perfume.heart_notes_en}
                baseNotes={isArabic ? perfume.base_notes_ar : perfume.base_notes_en}
                isArabic={isArabic}
              />
            </div>

            <div className="pt-4 border-t border-[#B08D57]/20">
              <PerformanceMeter
                longevity={perfume.longevity}
                sillage={perfume.sillage}
                intensity={perfume.intensity}
                isArabic={isArabic}
              />
            </div>

            <div className="pt-4 border-t border-[#B08D57]/20 divide-y divide-[#B08D57]/20">
              {accordions.map((acc) => (
                <div key={acc.id} className="py-4">
                  <button
                    type="button"
                    onClick={() => setActiveAccordion(activeAccordion === acc.id ? null : acc.id)}
                    className="w-full flex items-center justify-between text-left sm:text-right font-display text-sm uppercase tracking-wider text-[#14110F] dark:text-[#FBF6EE] hover:text-[#6B0F26] dark:hover:text-[#DFCA9B] transition-colors cursor-pointer"
                  >
                    <span>{acc.title}</span>
                    <ChevronDown
                      size={16}
                      className={`text-[#B08D57] transition-transform duration-300 ${
                        activeAccordion === acc.id ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                  <AnimatePresence>
                    {activeAccordion === acc.id && (
                      <motion.div
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: 'auto' }}
                        exit={{ opacity: 0, height: 0 }}
                        transition={{ duration: 0.3 }}
                        className="overflow-hidden pt-3 text-sm text-[#3A332D]/85 dark:text-[#FBF6EE]/80 leading-relaxed"
                        style={{ fontFamily: isArabic ? "'Amiri', serif" : 'var(--font-body)' }}
                      >
                        <p>{acc.content}</p>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              ))}
            </div>

            <ProductReviewsSection
              productSlug={perfume.slug}
              productId={perfume.id}
              productName={isArabic ? perfume.name_ar : perfume.name_en}
              initialReviews={perfume.reviews || []}
              isArabic={isArabic}
              onProductUpdated={(updated) => setPerfume(updated)}
            />
          </div>
        </div>

        {/* RELATED PERFUMES STRIP */}
        <div className="mt-28 pt-16 border-t border-[#B08D57]/20">
          <div className="text-center mb-12">
            <span className="font-display text-xs tracking-[0.3em] uppercase text-[#B08D57] block mb-2">
              {isArabic ? 'استكشف بقية المجموعة' : 'Complete The Collection'}
            </span>
            <h2
              className="text-3xl sm:text-4xl uppercase text-[#14110F] dark:text-[#FBF6EE]"
              style={{ fontFamily: isArabic ? "'Noto Naskh Arabic', serif" : "'Cormorant Garamond', Georgia, serif" }}
            >
              {isArabic ? 'برفانات وعطور مقترحة' : 'Companion Extraits'}
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
            {otherPerfumes.slice(0, 3).map((p) => (
              <ProductCard key={p.id} perfume={p} isArabic={isArabic} />
            ))}
          </div>
        </div>
      </div>

      {/* STICKY BOTTOM BAR FOR MOBILE */}
      <AnimatePresence>
        {showStickyBar && (
          <motion.div
            initial={{ y: 100 }}
            animate={{ y: 0 }}
            exit={{ y: 100 }}
            transition={{ duration: 0.3 }}
            className="fixed bottom-0 inset-x-0 z-40 lg:hidden p-4 ios-glass dark:ios-glass-dark bg-[#FBF6EE]/90 dark:bg-[#14110F]/90 text-[#14110F] dark:text-[#FBF6EE] border-t border-[#B08D57]/30 shadow-2xl flex items-center justify-between gap-4"
          >
            <div>
              <span className="font-display text-xs uppercase tracking-wider block text-[#14110F] dark:text-[#FBF6EE] truncate max-w-[140px]">
                {isArabic ? perfume.name_ar : perfume.name_en}
              </span>
              <span className="font-display text-sm font-semibold text-[#6B0F26] dark:text-[#DFCA9B]">
                {totalVariantPrice.toLocaleString()} EGP
              </span>
            </div>

            <button
              type="button"
              onClick={handleAddToCart}
              className="flex-1 py-3 px-5 rounded-full bg-[#14110F] dark:bg-[#6B0F26] hover:bg-[#6B0F26] dark:hover:bg-[#8B1835] text-[#FBF6EE] font-display text-xs uppercase tracking-widest flex items-center justify-center gap-2 shadow-lg transition-colors cursor-pointer"
            >
              <ShoppingBag size={14} />
              <span>{isArabic ? 'أضف للحقيبة' : 'Add to Bag'}</span>
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      <WaitingListModal
        isOpen={isWaitlistOpen}
        onClose={() => setIsWaitlistOpen(false)}
        product={perfume}
        variant={selectedVariant}
      />
    </div>
  );
}
