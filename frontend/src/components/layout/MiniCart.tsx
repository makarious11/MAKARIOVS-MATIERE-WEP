'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { usePathname } from 'next/navigation';
import { motion, AnimatePresence } from 'framer-motion';
import { X, Plus, Minus, Trash2, ArrowRight, Tag, Sparkles, Truck } from 'lucide-react';
import { useCartStore } from '@/store/cartStore';
import { useUIStore } from '@/store/uiStore';
import { WaxSeal } from '@/components/ui/WaxSeal';
import { Price } from '@/components/ui/Price';
import { FREE_SHIPPING_THRESHOLD_EGP, isAdminRoute } from '@/lib/constants';
import { CANONICAL_PERFUMES, PerfumeData } from '@/lib/catalog';
import { trackCommerceEvent } from '@/lib/analytics';

export const MiniCart: React.FC = () => {
  const { isCartOpen, closeCart } = useUIStore();
  const { items, subtotal, discount, total, coupon, addItem, updateQty, removeItem, applyCoupon, removeCoupon } =
    useCartStore();
  const pathname = usePathname();
  const isArabic = pathname.startsWith('/ar');

  const [freeShippingThreshold, setFreeShippingThreshold] = useState<number>(FREE_SHIPPING_THRESHOLD_EGP);
  const [upsellSlugSetting, setUpsellSlugSetting] = useState<string>('auto');
  const [liveProducts, setLiveProducts] = useState<PerfumeData[]>(CANONICAL_PERFUMES);

  useEffect(() => {
    const loadLive = () => {
      fetch('/api/v1/store-settings', { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .then((j) => {
          if (j?.data) {
            setFreeShippingThreshold(Number(j.data.freeShippingThresholdEgp ?? FREE_SHIPPING_THRESHOLD_EGP));
            setUpsellSlugSetting(String(j.data.upsellProductSlug || 'auto'));
          }
        })
        .catch(() => {});

      fetch('/api/v1/products', { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .then((j) => {
          if (Array.isArray(j?.data)) setLiveProducts(j.data);
        })
        .catch(() => {});

      // Re-validate any persisted coupon against server min_order/active rules
      if (coupon?.code) {
        fetch('/api/v1/coupons/apply', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code: coupon.code, subtotal }),
        })
          .then(async (r) => {
            const d = await r.json().catch(() => null);
            if (r.ok && d?.data) {
              applyCoupon(d.data);
            } else if (r.status === 404 || r.status === 422) {
              removeCoupon();
              if (d?.message) setCouponError(d.message);
            }
          })
          .catch(() => {});
      }
    };

    if (isCartOpen) loadLive();
    window.addEventListener('lv_store_settings_updated', loadLive);
    return () => window.removeEventListener('lv_store_settings_updated', loadLive);
  }, [isCartOpen]);

  const freeShippingEnabled = freeShippingThreshold > 0;
  const remainingForFreeShipping = freeShippingEnabled ? Math.max(0, freeShippingThreshold - subtotal) : 0;
  const freeShippingProgressPct = freeShippingEnabled
    ? Math.min(100, Math.round((subtotal / freeShippingThreshold) * 100))
    : 0;

  // Dynamic 1-Click Complementary Add-On controlled from Admin
  const cartSlugs = new Set(items.map((i) => i.product.slug));
  const upsellProduct = (() => {
    if (upsellSlugSetting === 'none') return undefined;
    if (upsellSlugSetting !== 'auto') {
      const explicit = liveProducts.find(
        (p) =>
          p.slug === upsellSlugSetting &&
          p.is_hidden !== true &&
          !cartSlugs.has(p.slug) &&
          p.variants.some((v) => (v.stock ?? 0) > 0)
      );
      return explicit;
    }
    return liveProducts.find(
      (p) =>
        p.is_hidden !== true &&
        !cartSlugs.has(p.slug) &&
        (p.slug === 'lip-gloss-dusty-rose' || p.slug === 'coffret-decouverte') &&
        p.variants.some((v) => (v.stock ?? 0) > 0)
    ) || liveProducts.find(
      (p) => p.is_hidden !== true && !cartSlugs.has(p.slug) && p.variants.some((v) => (v.stock ?? 0) > 0)
    );
  })();
  const upsellVariant = upsellProduct?.variants.find((v) => (v.stock ?? 0) > 0);

  const handleAddUpsell = () => {
    if (!upsellProduct || !upsellVariant) return;
    const payload: any = {
      id: upsellProduct.id,
      slug: upsellProduct.slug,
      name_en: upsellProduct.name_en,
      name_ar: upsellProduct.name_ar,
      images: [
        {
          id: 1,
          product_id: upsellProduct.id,
          url: upsellProduct.images.bottle,
          alt_en: upsellProduct.name_en,
          alt_ar: upsellProduct.name_ar,
          sort_order: 1,
        },
      ],
      variants: upsellProduct.variants,
    };
    addItem(payload, upsellVariant, 1);
    trackCommerceEvent('AddToCart', {
      content_ids: [upsellProduct.slug],
      content_name: isArabic ? upsellProduct.name_ar : upsellProduct.name_en,
      value: upsellVariant.price,
      currency: 'EGP',
      quantity: 1,
    });
  };

  const [couponCode, setCouponCode] = useState('');
  const [couponError, setCouponError] = useState('');
  const [couponLoading, setCouponLoading] = useState(false);

  const handleApplyCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!couponCode.trim()) return;
    setCouponLoading(true);
    setCouponError('');

    try {
      const res = await fetch('/api/v1/coupons/apply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: couponCode.trim(), subtotal }),
      });
      const data = await res.json();
      if (!res.ok) {
        setCouponError(data.message || (isArabic ? 'رمز الخصم غير صالح' : 'Invalid coupon code'));
      } else {
        applyCoupon(data.data);
        setCouponCode('');
      }
    } catch {
      setCouponError(
        isArabic ? 'تعذر التحقق من الكود، يرجى المحاولة مرة أخرى' : 'Could not verify coupon code'
      );
    } finally {
      setCouponLoading(false);
    }
  };

  // Hide storefront cart drawer on dedicated Admin Console routes
  if (isAdminRoute(pathname)) return null;

  return (
    <AnimatePresence>
      {isCartOpen && (
        <div className="fixed inset-0 z-[100] flex justify-end">
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.3 }}
            onClick={closeCart}
            className="fixed inset-0 bg-[#14110F]/65 backdrop-blur-sm"
          />

          {/* Drawer panel */}
          <motion.div
            initial={{ x: isArabic ? '-100%' : '100%' }}
            animate={{ x: 0 }}
            exit={{ x: isArabic ? '-100%' : '100%' }}
            transition={{ type: 'spring', damping: 30, stiffness: 300 }}
            className={`relative z-10 w-full max-w-md bg-[#FDFBF7] dark:bg-[#0D0A08] h-full shadow-[0_25px_70px_rgba(0,0,0,0.45)] flex flex-col justify-between border-${
              isArabic ? 'r' : 'l'
            } border-[#B08D57]/30`}
          >
            {/* Header */}
            <div className="p-5 sm:p-6 border-b border-[#B08D57]/25 flex items-center justify-between bg-[#FDFBF7] dark:bg-[#140F0D]">
              <div className="flex items-center gap-3">
                <WaxSeal size={32} />
                <h3 className="font-display uppercase text-sm sm:text-base tracking-widest text-[#14110F] dark:text-[#FDFBF7]">
                  {isArabic ? 'حقيبة الشراء' : 'Your Bag'}
                </h3>
              </div>
              <button
                onClick={closeCart}
                className="p-2 rounded-full text-[#14110F] dark:text-[#FDFBF7] hover:text-[#6B1D2F] dark:hover:text-[#DFCA9B] hover:bg-[#B08D57]/10 transition-colors cursor-pointer"
                aria-label="Close cart drawer"
              >
                <X size={20} strokeWidth={1.5} />
              </button>
            </div>

            {/* Free Shipping Progress Bar (dynamic from Admin settings) */}
            {items.length > 0 && freeShippingEnabled && (
              <div className="px-6 py-3 bg-[#F2E6D5]/80 dark:bg-[#1C1613] border-b border-[#B08D57]/25 space-y-1.5">
                <div className="flex items-center justify-between text-[11px] font-display text-[#14110F] dark:text-[#FBF6EE]">
                  <span className="flex items-center gap-1.5">
                    <Truck size={13} className="text-[#6B0F26] dark:text-[#D4AF37]" />
                    {remainingForFreeShipping === 0
                      ? isArabic
                        ? '✨ حصلتِ على شحن مجاني ومؤمن لجميع المحافظات!'
                        : '✨ Complimentary insured shipping unlocked!'
                      : isArabic
                      ? `أضف بـ ${remainingForFreeShipping.toLocaleString()} ج.م أخرى للحصول على شحن مجاني`
                      : `Add ${remainingForFreeShipping.toLocaleString()} EGP more for Free Shipping`}
                  </span>
                  <span className="text-[10px] font-mono text-[#8C6E3D] dark:text-[#DFCA9B]">
                    {freeShippingProgressPct}%
                  </span>
                </div>
                <div className="w-full h-1.5 rounded-full bg-[#14110F]/10 dark:bg-white/10 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#6B0F26] via-[#B08D57] to-[#D4AF37] transition-all duration-500"
                    style={{ width: `${freeShippingProgressPct}%` }}
                  />
                </div>
              </div>
            )}

            {/* Items list / Empty state */}
            <div className="flex-1 overflow-y-auto p-6 space-y-6">
              {items.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center py-16 space-y-4">
                  <WaxSeal size={64} />
                  <p className="font-display text-lg uppercase tracking-wider text-[#14110F] dark:text-[#FDFBF7]">
                    {isArabic ? 'حقيبتك فارغة' : 'Your bag is empty'}
                  </p>
                  <p className="font-body text-xs text-[#3A332D]/75 dark:text-[#DFCA9B]/75 max-w-xs">
                    {isArabic
                      ? 'تصفحي منتجات لافينوس واختاري اللي يعجبك لإضافته للسلة.'
                      : 'Explore L’VENUS creations and add your favorites to your bag.'}
                  </p>
                  <Link
                    href={isArabic ? '/ar/shop' : '/shop'}
                    onClick={closeCart}
                    className="mt-4 px-6 py-2.5 rounded-full bg-[#6B1D2F] hover:bg-[#8A1D2E] text-[#FDFBF7] font-display text-xs uppercase tracking-widest transition-colors shadow-md"
                  >
                    {isArabic ? 'تصفح المتجر' : 'Explore Collection'}
                  </Link>
                </div>
              ) : (
                <div className="space-y-4">
                  {items.map((item) => (
                    <div
                      key={item.variant.id}
                      className="p-4 rounded-2xl bg-[#F1EADA]/70 dark:bg-[#191210] border border-[#B08D57]/25 dark:border-[#B08D57]/30 flex gap-4 items-center shadow-sm"
                    >
                      {/* Thumbnail image */}
                      <div className="relative w-16 h-20 rounded-xl overflow-hidden bg-[#FDFBF7] dark:bg-[#0D0A08] flex-shrink-0 border border-[#B08D57]/25">
                        <Image
                          src={item.product.images?.[0]?.url || '/images/products/packaging-mockup.jpg'}
                          alt={isArabic ? item.product.name_ar : item.product.name_en}
                          fill
                          className="object-cover"
                          sizes="64px"
                        />
                      </div>

                      {/* Info & steppers */}
                      <div className="flex-1 min-w-0">
                        <h4 className="font-display text-sm uppercase tracking-wide text-[#14110F] dark:text-[#FDFBF7] truncate">
                          {isArabic ? item.product.name_ar : item.product.name_en}
                        </h4>
                        <p className="font-body text-xs text-[#8C6E3D] dark:text-[#DFCA9B]">
                          <span dir="ltr" className="ltr-isolate">
                            {item.variant.size_ml} ml
                          </span>
                        </p>
                        {(() => {
                          const liveProd = liveProducts.find((p) => p.slug === item.product.slug);
                          const liveVar =
                            liveProd?.variants?.find((v) => v.id === item.variant.id || v.size_ml === item.variant.size_ml) ||
                            liveProd?.variants?.[0];
                          const compareAt =
                            (typeof item.variant.compare_at_price === 'number' && item.variant.compare_at_price > item.variant.price
                              ? item.variant.compare_at_price
                              : null) ||
                            (typeof liveVar?.compare_at_price === 'number' && liveVar.compare_at_price > item.variant.price
                              ? liveVar.compare_at_price
                              : null);
                          const itemSavings = compareAt ? (compareAt - item.variant.price) * item.quantity : 0;
                          return (
                            <div className="flex flex-wrap items-baseline gap-2 mt-1">
                              <span className="font-display text-xs font-semibold text-[#14110F] dark:text-[#FDFBF7]">
                                <Price amount={item.variant.price * item.quantity} />
                              </span>
                              {compareAt && (
                                <span className="text-[11px] text-stone-400 line-through decoration-stone-400/80">
                                  <Price amount={compareAt * item.quantity} />
                                </span>
                              )}
                              {itemSavings > 0 && (
                                <span className="text-[10px] font-display px-2 py-0.5 rounded-full bg-emerald-600/15 text-emerald-700 dark:text-emerald-300 font-semibold">
                                  {isArabic ? (
                                    <>وفر <Price amount={itemSavings} /></>
                                  ) : (
                                    <>Save <Price amount={itemSavings} /></>
                                  )}
                                </span>
                              )}
                            </div>
                          );
                        })()}

                        {/* Stepper */}
                        <div className="flex items-center gap-3 mt-2">
                          <div className="flex items-center border border-[#14110F]/20 dark:border-[#B08D57]/30 rounded-full px-2 py-0.5 bg-[#FDFBF7] dark:bg-[#161210]">
                            <button
                              onClick={() => updateQty(item.variant.id, item.quantity - 1)}
                              className="text-[#14110F] dark:text-[#FDFBF7] hover:text-[#6B1D2F] dark:hover:text-[#B08D57] p-0.5 cursor-pointer"
                              aria-label="Decrease quantity"
                            >
                              <Minus size={12} />
                            </button>
                            <span className="mx-2 font-display text-xs text-[#14110F] dark:text-[#FDFBF7]">{item.quantity}</span>
                            <button
                              onClick={() => updateQty(item.variant.id, item.quantity + 1)}
                              className="text-[#14110F] dark:text-[#FDFBF7] hover:text-[#6B1D2F] dark:hover:text-[#B08D57] p-0.5 cursor-pointer"
                              aria-label="Increase quantity"
                            >
                              <Plus size={12} />
                            </button>
                          </div>

                          <button
                            onClick={() => removeItem(item.variant.id)}
                            className="text-[#3A332D]/40 dark:text-[#FDFBF7]/40 hover:text-[#6B1D2F] transition-colors p-1 cursor-pointer"
                            aria-label="Remove item"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}

                  {/* 1-Click Complementary Add-On (Upsell) */}
                  {upsellProduct && upsellVariant && (
                    <div className="mt-4 p-3.5 rounded-xl bg-gradient-to-r from-[#FDFBF7] to-[#F2E6D5] dark:from-[#1A1311] dark:to-[#260711] border border-[#B08D57]/40 flex items-center gap-3">
                      <div className="relative w-12 h-14 rounded-lg overflow-hidden bg-[#FDFBF7] flex-shrink-0 border border-[#B08D57]/25">
                        <Image
                          src={upsellProduct.images.bottle}
                          alt={isArabic ? upsellProduct.name_ar : upsellProduct.name_en}
                          fill
                          className="object-cover"
                          sizes="48px"
                        />
                      </div>
                      <div className="flex-1 min-w-0">
                        <span className="text-[10px] font-display uppercase tracking-widest text-[#B08D57] flex items-center gap-1">
                          <Sparkles size={10} />
                          {isArabic ? 'لمسة تكميلية مقترحة' : 'Atelier Pairing'}
                        </span>
                        <h5 className="font-display text-xs text-[#14110F] dark:text-[#FBF6EE] truncate">
                          {isArabic ? upsellProduct.name_ar : upsellProduct.name_en}
                        </h5>
                        <div className="flex flex-wrap items-baseline gap-1.5 mt-0.5">
                          <span className="text-[11px] font-semibold text-[#6B0F26] dark:text-[#DFCA9B]">
                            <Price amount={upsellVariant.price} />
                          </span>
                          {upsellVariant.compare_at_price && upsellVariant.compare_at_price > upsellVariant.price && (
                            <>
                              <span className="text-[10px] text-stone-400 line-through decoration-stone-400/80">
                                <Price amount={upsellVariant.compare_at_price} />
                              </span>
                              <span className="text-[9px] font-display px-1.5 py-0.5 rounded-full bg-emerald-600/15 text-emerald-700 dark:text-emerald-300 font-semibold">
                                {isArabic ? (
                                  <>وفر <Price amount={upsellVariant.compare_at_price - upsellVariant.price} /></>
                                ) : (
                                  <>Save <Price amount={upsellVariant.compare_at_price - upsellVariant.price} /></>
                                )}
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={handleAddUpsell}
                        className="px-3 py-1.5 rounded-full bg-[#14110F] dark:bg-[#B08D57] text-[#FDFBF7] dark:text-[#14110F] text-[11px] font-display uppercase tracking-wider hover:bg-[#6B0F26] transition-colors cursor-pointer shrink-0"
                      >
                        {isArabic ? '+ أضف' : '+ Add'}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Footer with summary & checkout */}
            {items.length > 0 && (
              <div className="p-6 bg-[#F1EADA] dark:bg-[#161210] border-t border-[#B08D57]/30 space-y-4">
                {/* Coupon input */}
                {coupon ? (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between p-2.5 rounded-lg bg-[#B08D57]/15 border border-[#B08D57]/40 text-xs">
                      <span className="font-display tracking-wider text-[#8C6E3D] dark:text-[#DFCA9B] flex items-center gap-1.5">
                        <Tag size={13} />
                        {coupon.code} ({coupon.type === 'percent' ? `${coupon.value}%` : `${coupon.value} EGP`})
                      </span>
                      <button
                        onClick={removeCoupon}
                        className="text-[#6B1D2F] dark:text-[#DFCA9B] hover:underline text-[11px] font-display uppercase tracking-wider cursor-pointer"
                      >
                        {isArabic ? 'إزالة' : 'Remove'}
                      </button>
                    </div>
                    {Number((coupon as any).min_order || 0) > subtotal && (
                      <p className="text-[11px] text-amber-700 dark:text-amber-300">
                        {isArabic
                          ? `الكود يتطلب حد أدنى ${Number((coupon as any).min_order).toLocaleString()} ج.م — أضف بـ ${(Number((coupon as any).min_order) - subtotal).toLocaleString()} ج.م لتفعيله`
                          : `Requires min order of ${Number((coupon as any).min_order).toLocaleString()} EGP — add ${(Number((coupon as any).min_order) - subtotal).toLocaleString()} EGP more`}
                      </p>
                    )}
                    {(((coupon as any).allowed_payment_methods?.length > 0 &&
                      !(coupon as any).allowed_payment_methods.includes('cod')) ||
                      coupon.code.toUpperCase() === 'LVENUS10') && (
                      <p className="text-[11px] text-[#8C6E3D] dark:text-[#DFCA9B]">
                        {isArabic
                          ? '✨ يُفعّل عند الدفع عبر إنستا باي أو فودافون كاش فقط'
                          : '✨ Valid for InstaPay or Vodafone Cash payments only'}
                      </p>
                    )}
                  </div>
                ) : (
                  <form onSubmit={handleApplyCoupon} className="flex gap-2">
                    <input
                      type="text"
                      value={couponCode}
                      onChange={(e) => setCouponCode(e.target.value)}
                      placeholder={isArabic ? 'رمز الخصم (جرب LVENUS10)' : 'Promo code (try LVENUS10)'}
                      className="flex-1 px-3 py-2 text-xs rounded-full bg-[#FDFBF7] dark:bg-[#0D0A08] border border-[#B08D57]/30 uppercase tracking-wider focus:outline-none focus:border-[#B08D57] text-[#14110F] dark:text-[#FDFBF7]"
                    />
                    <button
                      type="submit"
                      disabled={couponLoading}
                      className="px-4 py-2 rounded-full bg-[#14110F] dark:bg-[#1E1714] text-[#FDFBF7] font-display text-xs uppercase tracking-wider hover:bg-[#6B1D2F] dark:hover:bg-[#8A1D2E] border border-[#B08D57]/40 transition-colors disabled:opacity-50 cursor-pointer"
                    >
                      {couponLoading ? '...' : isArabic ? 'تطبيق' : 'Apply'}
                    </button>
                  </form>
                )}
                {couponError && <p className="text-[11px] text-[#6B1D2F]">{couponError}</p>}

                {/* Subtotals */}
                <div className="space-y-1.5 text-xs font-display">
                  <div className="flex justify-between text-[#3A332D] dark:text-[#FDFBF7]/80">
                    <span>{isArabic ? 'المجموع الفرعي' : 'Subtotal'}</span>
                    <Price amount={subtotal} />
                  </div>
                  {discount > 0 && (
                    <div className="flex justify-between text-[#6B1D2F] dark:text-[#DFCA9B]">
                      <span>{isArabic ? 'الخصم' : 'Discount'}</span>
                      <span>-<Price amount={discount} /></span>
                    </div>
                  )}
                  {(() => {
                    const productSavings = items.reduce((acc, it) => {
                      const liveProd = liveProducts.find((p) => p.slug === it.product.slug);
                      const liveVar =
                        liveProd?.variants?.find((v) => v.id === it.variant.id || v.size_ml === it.variant.size_ml) ||
                        liveProd?.variants?.[0];
                      const cmp =
                        (typeof it.variant.compare_at_price === 'number' && it.variant.compare_at_price > it.variant.price
                          ? it.variant.compare_at_price
                          : null) ||
                        (typeof liveVar?.compare_at_price === 'number' && liveVar.compare_at_price > it.variant.price
                          ? liveVar.compare_at_price
                          : null);
                      return acc + (cmp ? (cmp - it.variant.price) * it.quantity : 0);
                    }, 0);
                    const totalSavings = productSavings + discount;
                    if (totalSavings <= 0) return null;
                    return (
                      <div className="flex justify-between text-emerald-700 dark:text-emerald-400 font-semibold">
                        <span>{isArabic ? 'إجمالي التوفير' : 'Total Savings'}</span>
                        <span><Price amount={totalSavings} /></span>
                      </div>
                    );
                  })()}
                  <div className="flex justify-between text-[#14110F] dark:text-[#FDFBF7] font-bold text-sm pt-2 border-t border-[#B08D57]/30">
                    <span>{isArabic ? 'الإجمالي التقديري' : 'Total'}</span>
                    <Price amount={total} />
                  </div>
                </div>

                {/* Checkout Button */}
                <Link
                  href={isArabic ? '/ar/checkout' : '/checkout'}
                  onClick={closeCart}
                  className="w-full py-3.5 rounded-full bg-[#6B1D2F] hover:bg-[#8A1D2E] border border-[#B08D57]/55 text-[#FDFBF7] font-display text-xs uppercase tracking-widest flex items-center justify-center gap-2 transition-all duration-300 shadow-lg group cursor-pointer"
                >
                  <span>{isArabic ? 'المتابعة للشراء' : 'Proceed to Checkout'}</span>
                  <ArrowRight
                    size={14}
                    className={isArabic ? 'rotate-180 group-hover:-translate-x-1 transition-transform' : 'group-hover:translate-x-1 transition-transform'}
                  />
                </Link>
              </div>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
