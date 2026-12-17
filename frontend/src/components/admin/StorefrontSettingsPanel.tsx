'use client';

import React, { useEffect, useState } from 'react';
import { Truck, Sparkles, Check, Save } from 'lucide-react';
import { PerfumeData } from '@/lib/catalog';

interface StorefrontSettingsPanelProps {
  products: PerfumeData[];
  isArabic: boolean;
}

export function StorefrontSettingsPanel({ products, isArabic }: StorefrontSettingsPanelProps) {
  const [threshold, setThreshold] = useState<string>('2500');
  const [upsellSlug, setUpsellSlug] = useState<string>('auto');
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    fetch('/api/v1/store-settings', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (j?.data) {
          setThreshold(String(j.data.freeShippingThresholdEgp ?? 2500));
          setUpsellSlug(String(j.data.upsellProductSlug || 'auto'));
        }
      })
      .catch(() => {});
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSavedNotice(false);
    try {
      const res = await fetch('/api/v1/store-settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          freeShippingThresholdEgp: Math.max(0, Math.round(Number(threshold) || 0)),
          upsellProductSlug: upsellSlug,
        }),
      });
      if (res.ok) {
        setSavedNotice(true);
        window.dispatchEvent(new CustomEvent('lv_store_settings_updated'));
        setTimeout(() => setSavedNotice(false), 3000);
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      onSubmit={handleSave}
      className="p-4 sm:p-5 rounded-3xl bg-[#F2E6D5]/55 dark:bg-[#260711] border border-[#B08D57]/30 space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Truck size={16} className="text-[#B08D57]" />
          <h3 className="font-display text-sm text-[#14110F] dark:text-[#FBF6EE]">
            {isArabic ? 'إعدادات السلة والشحن المجاني والمنتج المقترح' : 'Cart, Free Shipping & Upsell Settings'}
          </h3>
        </div>
        {savedNotice && (
          <span className="inline-flex items-center gap-1 text-xs text-emerald-600 dark:text-emerald-400 font-medium">
            <Check size={14} />
            {isArabic ? 'تم الحفظ والتطبيق فوراً' : 'Saved & live'}
          </span>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="space-y-1.5">
          <label className="text-xs font-medium text-[#3A332D] dark:text-[#DFCA9B] flex items-center gap-1.5">
            <Truck size={13} />
            {isArabic
              ? 'الحد الأدنى للشحن المجاني (ج.م) — اكتب 0 لإيقافه'
              : 'Free Shipping Threshold (EGP) — set 0 to disable'}
          </label>
          <input
            type="number"
            min={0}
            max={100000}
            step={50}
            value={threshold}
            onChange={(e) => setThreshold(e.target.value)}
            className="w-full px-3.5 py-2.5 rounded-xl bg-[#FDFBF7] dark:bg-[#14100E] border border-[#B08D57]/35 text-xs text-[#14110F] dark:text-[#FBF6EE] focus:outline-none focus:border-[#B08D57]"
          />
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-medium text-[#3A332D] dark:text-[#DFCA9B] flex items-center gap-1.5">
            <Sparkles size={13} />
            {isArabic ? 'المنتج المقترح داخل السلة (Upsell)' : 'Recommended Cart Upsell Product'}
          </label>
          <select
            value={upsellSlug}
            onChange={(e) => setUpsellSlug(e.target.value)}
            className="w-full px-3.5 py-2.5 rounded-xl bg-[#FDFBF7] dark:bg-[#14100E] border border-[#B08D57]/35 text-xs text-[#14110F] dark:text-[#FBF6EE] focus:outline-none focus:border-[#B08D57]"
          >
            <option value="auto">
              {isArabic ? 'تلقائي (أفضل منتج متوفر غير موجود بالسلة)' : 'Automatic (Smart in-stock pick)'}
            </option>
            <option value="none">
              {isArabic ? 'إخفاء المنتج المقترح من السلة' : 'Hide upsell card from cart'}
            </option>
            {products.map((p) => (
              <option key={p.slug} value={p.slug}>
                {isArabic ? p.name_ar : p.name_en} {p.is_hidden ? (isArabic ? '(مخفي)' : '(Hidden)') : ''}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="flex justify-end">
        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-1.5 px-5 py-2 rounded-full bg-[#6B0F26] hover:bg-[#8B1835] text-white text-xs font-display uppercase tracking-wider transition-colors cursor-pointer disabled:opacity-60 shadow-sm"
        >
          <Save size={13} />
          <span>{saving ? (isArabic ? 'جاري الحفظ...' : 'Saving...') : isArabic ? 'حفظ الإعدادات' : 'Save Settings'}</span>
        </button>
      </div>
    </form>
  );
}
