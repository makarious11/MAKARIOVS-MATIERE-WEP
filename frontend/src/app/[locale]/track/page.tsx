'use client';

import React, { useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { Search, PackageCheck, AlertCircle } from 'lucide-react';
import { WaxSeal } from '@/components/ui/WaxSeal';
import { BotanicalPattern } from '@/components/ui/BotanicalPattern';

export default function TrackOrderPage() {
  const pathname = usePathname();
  const router = useRouter();
  const isArabic = Boolean(pathname?.startsWith('/ar'));
  const [orderRef, setOrderRef] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleTrack = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = orderRef.trim().toUpperCase();
    setError('');
    if (!/^LV-[A-Z0-9]{4,14}$/.test(clean)) {
      setError(
        isArabic
          ? 'يرجى إدخال رقم طلب صحيح يبدأ بـ LV- (مثال: LV-8A4F2C10).'
          : 'Please enter a valid order reference starting with LV- (e.g. LV-8A4F2C10).'
      );
      return;
    }

    setLoading(true);
    try {
      const res = await fetch(`/api/v1/orders/${encodeURIComponent(clean)}`);
      if (!res.ok) {
        setError(
          isArabic
            ? 'لم يتم العثور على طلب بهذا الرقم. تأكد من الرقم المرسل لك عند إتمام الطلب.'
            : 'Order reference not found. Please double-check your confirmation number.'
        );
        return;
      }
      router.push(`${isArabic ? '/ar' : ''}/orders/${clean}`);
    } catch {
      setError(isArabic ? 'حدث خطأ في الاتصال، حاول مرة أخرى.' : 'Connection error, please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      dir={isArabic ? 'rtl' : 'ltr'}
      className="relative min-h-screen bg-[#FDFBF7] dark:bg-[#0D0A08] text-[#14110F] dark:text-[#FDFBF7] pt-32 sm:pt-40 pb-24 overflow-hidden"
    >
      <BotanicalPattern opacity={0.04} />
      <div className="max-w-xl mx-auto px-4 sm:px-6 relative z-10">
        <div className="p-8 sm:p-10 rounded-3xl bg-[#F2E6D5]/75 dark:bg-[#161210] border border-[#B08D57]/35 shadow-xl space-y-6 text-center">
          <div className="flex justify-center">
            <WaxSeal size={48} />
          </div>
          <div className="space-y-2">
            <span className="font-display text-xs uppercase tracking-[0.3em] text-[#B08D57] block">
              {isArabic ? 'متابعة الشحنات الملكية' : 'Royal Courier Dispatch'}
            </span>
            <h1
              className="text-3xl sm:text-4xl uppercase tracking-wider"
              style={{ fontFamily: isArabic ? "'Noto Naskh Arabic', serif" : "'Cormorant Garamond', Georgia, serif" }}
            >
              {isArabic ? 'تتبع حالة طلبك' : 'Track Your Order'}
            </h1>
            <p className="text-xs sm:text-sm text-[#3A332D]/75 dark:text-[#DFCA9B]/75">
              {isArabic
                ? 'أدخل رقم الطلب المرجعي (LV-XXXXXXXX) للاطلاع الفوري على حالة التجهيز والدفع والشحن.'
                : 'Enter your order reference (LV-XXXXXXXX) for live fulfillment and payment verification status.'}
            </p>
          </div>

          {error && (
            <div className="p-3.5 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-700 dark:text-red-300 flex items-center justify-center gap-2">
              <AlertCircle size={15} />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleTrack} className="space-y-4">
            <div className="relative">
              <input
                type="text"
                required
                dir="ltr"
                value={orderRef}
                onChange={(e) => setOrderRef(e.target.value.toUpperCase())}
                placeholder="LV-XXXXXXXX"
                className="w-full px-5 py-3.5 rounded-full bg-[#FDFBF7] dark:bg-[#0D0A08] border border-[#B08D57]/40 text-center font-mono text-sm tracking-widest uppercase focus:outline-none focus:border-[#6B0F26] dark:focus:border-[#D4AF37]"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3.5 rounded-full bg-[#14110F] dark:bg-[#6B0F26] hover:bg-[#6B0F26] dark:hover:bg-[#8B1835] text-[#FDFBF7] font-display text-xs uppercase tracking-widest flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
            >
              {loading ? <Search size={15} className="animate-spin" /> : <PackageCheck size={15} />}
              <span>{loading ? (isArabic ? 'جارٍ البحث...' : 'Locating...') : isArabic ? 'عرض تفاصيل الطلب' : 'Track Order'}</span>
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
