'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Check, X, RefreshCw } from 'lucide-react';

interface PendingReviewItem {
  id: number;
  product_slug: string;
  name: string;
  rating: number;
  body_ar: string;
  body_en: string;
  submitted_at: string;
}

export function PendingReviewsPanel({ isArabic }: { isArabic: boolean }) {
  const [items, setItems] = useState<PendingReviewItem[]>([]);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/v1/reviews?pending=1', { cache: 'no-store' });
      const json = await res.json().catch(() => null);
      if (res.ok && Array.isArray(json?.pending)) setItems(json.pending);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const moderate = async (id: number, action: 'approve' | 'reject') => {
    setBusyId(id);
    try {
      const res = await fetch('/api/v1/reviews', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, action }),
      });
      if (res.ok) {
        setItems((prev) => prev.filter((r) => r.id !== id));
        if (action === 'approve') window.dispatchEvent(new CustomEvent('lv_reviews_updated'));
      }
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section className="p-5 rounded-3xl bg-[#F2E6D5]/50 dark:bg-[#260711] border border-[#B08D57]/25 space-y-3">
      <div className="flex items-center justify-between gap-3">
        <h3 className="font-display text-sm text-[#14110F] dark:text-[#FBF6EE]">
          {isArabic ? 'التقييمات المعلقة للمراجعة' : 'Pending reviews'}{' '}
          <span className="text-[#B08D57]">({items.length})</span>
        </h3>
        <button
          type="button"
          onClick={() => void load()}
          aria-label={isArabic ? 'تحديث' : 'Refresh'}
          className="p-2 rounded-full border border-[#B08D57]/40 text-[#8C6E3D] dark:text-[#DFCA9B] cursor-pointer"
        >
          <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
        </button>
      </div>

      {items.length === 0 ? (
        <p className="text-xs text-[#3A332D]/70 dark:text-[#DFCA9B]/70">
          {isArabic ? 'لا توجد تقييمات معلقة.' : 'No reviews waiting for approval.'}
        </p>
      ) : (
        <ul className="space-y-3">
          {items.map((r) => (
            <li
              key={r.id}
              className="p-3 rounded-2xl bg-[#FBF6EE] dark:bg-[#14100E] border border-[#B08D57]/20 flex flex-col sm:flex-row sm:items-start gap-3"
            >
              <div className="flex-1 min-w-0 space-y-1">
                <div className="text-xs text-[#14110F] dark:text-[#FBF6EE]">
                  <strong>{r.name}</strong> · {'★'.repeat(r.rating)} · <span className="opacity-70">{r.product_slug}</span>
                </div>
                <p className="text-xs leading-relaxed text-[#3A332D] dark:text-[#FBF6EE]/80 break-words">
                  {r.body_ar || r.body_en}
                </p>
              </div>
              <div className="flex gap-2 shrink-0">
                <button
                  type="button"
                  disabled={busyId === r.id}
                  onClick={() => void moderate(r.id, 'approve')}
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-full bg-[#2F6B3F] text-white text-[11px] cursor-pointer disabled:opacity-50"
                >
                  <Check size={12} /> {isArabic ? 'نشر' : 'Approve'}
                </button>
                <button
                  type="button"
                  disabled={busyId === r.id}
                  onClick={() => void moderate(r.id, 'reject')}
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-full bg-[#6B0F26] text-white text-[11px] cursor-pointer disabled:opacity-50"
                >
                  <X size={12} /> {isArabic ? 'رفض' : 'Reject'}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
