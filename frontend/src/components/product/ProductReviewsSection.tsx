'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Check, AlertCircle } from 'lucide-react';
import { WaxSeal } from '@/components/ui/WaxSeal';
import { StarRating } from '@/components/ui/StarRating';
import { PerfumeData, addProductReview, saveProductToCatalog } from '@/lib/catalog';

export interface ProductReviewItem {
  id: number | string;
  name: string;
  rating: number;
  date: string;
  body_en?: string;
  body_ar?: string;
  product_slug?: string;
  verified?: boolean;
}

interface ProductReviewsSectionProps {
  productSlug: string;
  productId?: number | string;
  productName?: string;
  initialReviews?: ProductReviewItem[];
  isArabic?: boolean;
  onProductUpdated?: (product: PerfumeData) => void;
  variant?: 'default' | 'lipgloss';
}

function mergeUniqueReviews(
  serverList: ProductReviewItem[],
  localList: ProductReviewItem[]
): ProductReviewItem[] {
  const seenIds = new Set<string>();
  const seenContent = new Set<string>();
  const merged: ProductReviewItem[] = [];

  for (const r of [...serverList, ...localList]) {
    if (!r || !r.name) continue;
    const idKey = String(r.id);
    const body = (r.body_ar || r.body_en || '').trim();
    const contentKey = `${r.name.trim().toLowerCase()}::${body.toLowerCase()}`;
    if (seenIds.has(idKey) || seenContent.has(contentKey)) continue;
    seenIds.add(idKey);
    seenContent.add(contentKey);
    merged.push(r);
  }

  return merged;
}

export const ProductReviewsSection: React.FC<ProductReviewsSectionProps> = ({
  productSlug,
  productId,
  productName,
  initialReviews = [],
  isArabic = false,
  onProductUpdated,
  variant = 'default',
}) => {
  const [serverReviews, setServerReviews] = useState<ProductReviewItem[]>([]);
  const [reviewName, setReviewName] = useState('');
  const [reviewBody, setReviewBody] = useState('');
  const [reviewOrderNumber, setReviewOrderNumber] = useState('');
  const [reviewRating, setReviewRating] = useState(5);
  const [submitting, setSubmitting] = useState(false);
  const [reviewSubmitted, setReviewSubmitted] = useState(false);
  const [reviewPending, setReviewPending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const fetchServerReviews = async () => {
    if (!productSlug) return;
    try {
      const res = await fetch(`/api/v1/reviews?product_slug=${encodeURIComponent(productSlug)}`, {
        cache: 'no-store',
      });
      if (!res.ok) return;
      const json = await res.json();
      if (Array.isArray(json?.reviews)) {
        setServerReviews(json.reviews);
      }
    } catch {}
  };

  useEffect(() => {
    void fetchServerReviews();
    const onUpdated = () => void fetchServerReviews();
    window.addEventListener('lv_reviews_updated', onUpdated);
    return () => window.removeEventListener('lv_reviews_updated', onUpdated);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [productSlug]);

  const reviews = useMemo(
    () => mergeUniqueReviews(serverReviews, initialReviews),
    [serverReviews, initialReviews]
  );

  const avgRating = useMemo(() => {
    if (reviews.length === 0) return '5.0';
    const sum = reviews.reduce((acc, r) => acc + (Number(r.rating) || 5), 0);
    return (sum / reviews.length).toFixed(1);
  }, [reviews]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = reviewName.trim();
    const cleanBody = reviewBody.trim();
    setErrorMsg(null);

    if (cleanName.length < 2 || cleanBody.length < 3) {
      setErrorMsg(
        isArabic
          ? 'يرجى كتابة الاسم (حرفين على الأقل) والتعليق (3 أحرف على الأقل).'
          : 'Please enter your name (min 2 chars) and review (min 3 chars).'
      );
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/v1/reviews', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: cleanName,
          rating: reviewRating,
          body: cleanBody,
          product_id: productId,
          product_slug: productSlug,
          order_number: reviewOrderNumber.trim() || undefined,
        }),
      });
      const data = await res.json().catch(() => null);

      // Moderated: accepted but waiting for owner approval
      if (res.ok && data?.pending) {
        setReviewPending(true);
        setReviewSubmitted(true);
        setReviewName('');
        setReviewBody('');
        setReviewRating(5);
        setTimeout(() => {
          setReviewSubmitted(false);
          setReviewPending(false);
        }, 8000);
        return;
      }

      if (!res.ok || !data?.review) {
        setErrorMsg(
          data?.message ||
            (isArabic ? 'تعذر حفظ التقييم حالياً، يرجى المحاولة مرة أخرى.' : 'Unable to save review right now.')
        );
        return;
      }

      const savedReview: ProductReviewItem = data.review;
      setServerReviews((prev) => mergeUniqueReviews([savedReview, ...prev], []));

      if (data.product) {
        saveProductToCatalog(data.product);
        onProductUpdated?.(data.product);
      } else {
        const updatedLocal = addProductReview(productSlug, {
          name: savedReview.name,
          rating: savedReview.rating,
          body_en: savedReview.body_en || cleanBody,
          body_ar: savedReview.body_ar || cleanBody,
        });
        if (updatedLocal) onProductUpdated?.(updatedLocal);
      }

      window.dispatchEvent(new CustomEvent('lv_reviews_updated'));
      setReviewSubmitted(true);
      setReviewName('');
      setReviewBody('');
      setReviewRating(5);
      setTimeout(() => setReviewSubmitted(false), 5000);
    } catch {
      setErrorMsg(
        isArabic ? 'حدث خطأ في الاتصال بالسيرفر، حاول مرة أخرى.' : 'Network error, please try again.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const useMarquee = reviews.length >= 3;

  const cardClass =
    variant === 'lipgloss'
      ? 'p-6 rounded-2xl bg-white/80 dark:bg-stone-900/70 border border-[#B08D57]/25 space-y-3 shadow-sm'
      : 'p-5 rounded-2xl bg-[#F2E6D5]/60 dark:bg-[#260711] border border-[#B08D57]/25 space-y-2.5 shadow-sm';

  const renderCard = (r: ProductReviewItem, keyPrefix: string, marqueeCard: boolean) => (
    <div
      key={`${keyPrefix}-${r.id}`}
      dir={isArabic ? 'rtl' : 'ltr'}
      className={`${cardClass} ${
        marqueeCard ? 'w-72 sm:w-80 shrink-0 flex flex-col justify-between' : ''
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="font-display text-xs font-semibold uppercase tracking-wider text-[#14110F] dark:text-[#FBF6EE] truncate">
            {r.name}
          </span>
          {r.verified && (
            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-emerald-600/15 text-emerald-700 dark:text-emerald-300 text-[9px] font-semibold shrink-0">
              <Check size={9} />
              {isArabic ? 'مشتري موثّق' : 'Verified'}
            </span>
          )}
        </div>
        <StarRating rating={Number(r.rating) || 5} size={12} />
      </div>
      <p
        className="text-xs sm:text-sm text-[#3A332D] dark:text-[#FBF6EE]/90 leading-relaxed italic"
        style={{ fontFamily: isArabic ? "'Amiri', serif" : "'EB Garamond', Georgia, serif" }}
      >
        “{isArabic ? r.body_ar || r.body_en : r.body_en || r.body_ar}”
      </p>
      <span className="font-mono text-[10px] text-[#3A332D]/50 dark:text-[#DFCA9B]/50 block">
        {r.date}
      </span>
    </div>
  );

  return (
    <div className="pt-8 border-t border-[#B08D57]/30 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <span className="font-display text-[11px] tracking-[0.25em] uppercase text-[#B08D57] block">
            {isArabic ? 'آراء عملاء الدار' : 'Atelier Correspondence'}
          </span>
          <h3 className="font-display text-lg sm:text-xl uppercase tracking-widest text-[#14110F] dark:text-[#FBF6EE]">
            {isArabic ? 'تقييمات وانطباعات العملاء' : 'Patron Reviews'}
          </h3>
          <span className="font-body text-xs text-[#8C6E3D] dark:text-[#DFCA9B]/80">
            {isArabic
              ? `${avgRating} ★ من ${reviews.length} تقييم موثق`
              : `${avgRating} ★ from ${reviews.length} verified impressions`}
          </span>
        </div>
        <WaxSeal size={34} />
      </div>

      {/* Reviews Display: Static Grid for 1-2 reviews, Infinite Horizontal Marquee when >= 3 */}
      {reviews.length === 0 ? (
        <p className="p-5 rounded-2xl bg-[#F2E6D5]/40 dark:bg-[#260711] border border-[#B08D57]/20 text-xs text-[#8C6E3D] dark:text-[#DFCA9B]/70 text-center italic">
          {isArabic
            ? 'كوني أول من يكتب انطباعه وتقييمه عن هذا المنتج.'
            : 'Be the first to share your impression of this creation.'}
        </p>
      ) : useMarquee ? (
        <div className="relative w-full overflow-hidden py-1" dir="ltr">
          <div className="flex gap-4 w-max animate-marquee hover:[animation-play-state:paused]">
            {[...reviews, ...reviews].map((r, idx) => renderCard(r, `m-${idx}`, true))}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {reviews.map((r, idx) => renderCard(r, `g-${idx}`, false))}
        </div>
      )}

      {/* Submit Review Form */}
      <div
        className={
          variant === 'lipgloss'
            ? 'p-6 sm:p-8 rounded-3xl bg-white/80 dark:bg-stone-900/80 border border-[#B08D57]/30 space-y-4'
            : 'p-6 rounded-2xl bg-[#F2E6D5]/80 dark:bg-[#260711] border border-[#B08D57]/40 space-y-4'
        }
      >
        <h4 className="font-display text-xs sm:text-sm uppercase tracking-widest text-[#14110F] dark:text-[#FBF6EE]">
          {isArabic
            ? productName
              ? `أضف تقييمك لـ ${productName}`
              : 'أضف تقييمك وانطباعك'
            : productName
            ? `Review ${productName}`
            : 'Write an Atelier Review'}
        </h4>

        {errorMsg && (
          <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-700 dark:text-red-300 flex items-center gap-2">
            <AlertCircle size={15} />
            <span>{errorMsg}</span>
          </div>
        )}

        {reviewSubmitted ? (
          <div className="p-4 rounded-xl bg-[#B08D57]/20 border border-[#B08D57] text-xs font-display text-[#14110F] dark:text-[#DFCA9B] flex items-center gap-2">
            <Check size={16} className="text-[#6B0F26] dark:text-[#DFCA9B]" />
            <span>
              {reviewPending
                ? isArabic
                  ? 'شكراً لك! تقييمك وصل وسيظهر بعد مراجعة سريعة من فريق الدار.'
                  : 'Thank you! Your review was received and will appear after a quick moderation.'
                : isArabic
                ? 'تم نشر تقييمك وحفظه بنجاح في أرشيف الدار!'
                : 'Your review has been published and saved to the maison archive.'}
            </span>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-3">
            <div className="flex items-center gap-2">
              <span className="text-xs font-display text-[#3A332D] dark:text-[#DFCA9B]">
                {isArabic ? 'التقييم:' : 'Rating:'}
              </span>
              <div className="flex gap-1">
                {[1, 2, 3, 4, 5].map((star) => (
                  <button
                    key={star}
                    type="button"
                    onClick={() => setReviewRating(star)}
                    className={`p-1 cursor-pointer text-base transition-transform hover:scale-110 ${
                      star <= reviewRating ? 'text-[#B08D57]' : 'text-gray-300 dark:text-stone-600'
                    }`}
                  >
                    ★
                  </button>
                ))}
              </div>
            </div>

            <input
              type="text"
              required
              placeholder={isArabic ? 'الاسم الكريم' : 'Your Name'}
              value={reviewName}
              onChange={(e) => setReviewName(e.target.value)}
              className="w-full px-4 py-2.5 rounded-xl bg-[#FDFBF7] dark:bg-[#140308] border border-[#B08D57]/30 text-xs text-[#14110F] dark:text-[#FBF6EE] focus:outline-none focus:border-[#B08D57]"
            />

            <input
              type="text"
              placeholder={isArabic ? 'رقم الطلب (اختياري — لشارة مشتري موثّق)' : 'Order # (optional — for Verified badge)'}
              value={reviewOrderNumber}
              onChange={(e) => setReviewOrderNumber(e.target.value)}
              className="w-full px-4 py-2.5 rounded-xl bg-[#FDFBF7] dark:bg-[#140308] border border-[#B08D57]/30 text-xs text-[#14110F] dark:text-[#FBF6EE] focus:outline-none focus:border-[#B08D57]"
            />

            <textarea
              required
              rows={3}
              placeholder={isArabic ? 'اكتب تقييمك وتجربتك هنا...' : 'Share your experience and impressions...'}
              value={reviewBody}
              onChange={(e) => setReviewBody(e.target.value)}
              className="w-full px-4 py-2.5 rounded-xl bg-[#FDFBF7] dark:bg-[#140308] border border-[#B08D57]/30 text-xs text-[#14110F] dark:text-[#FBF6EE] focus:outline-none focus:border-[#B08D57]"
            />

            <button
              type="submit"
              disabled={submitting}
              className="px-6 py-2.5 rounded-full bg-[#14110F] dark:bg-[#B08D57] text-[#FBF6EE] dark:text-[#14110F] font-display text-xs uppercase tracking-widest hover:bg-[#6B0F26] dark:hover:bg-[#DFCA9B] transition-colors cursor-pointer disabled:opacity-60"
            >
              {submitting
                ? isArabic
                  ? 'جارٍ النشر...'
                  : 'Publishing...'
                : isArabic
                ? 'نشر التقييم'
                : 'Submit Review'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
