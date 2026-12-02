import React from 'react';
import Link from 'next/link';
import { getLocale } from 'next-intl/server';
import { EGYPT_GOVERNORATES } from '@/lib/governorates';

export default async function ShippingPolicyPage() {
  const locale = await getLocale();
  const isArabic = locale === 'ar';

  return (
    <div className="relative min-h-screen bg-[#FBF8EE] dark:bg-[#0D0A08] text-[#14110F] dark:text-[#FDFBF7] pt-32 pb-24 transition-colors duration-300">
      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
        <div className="text-center space-y-2">
          <span className="font-display text-xs tracking-[0.3em] uppercase text-[#B08D57]">
            {isArabic ? 'لوجستيات التوصيل الملكي' : 'Maison Logistics'}
          </span>
          <h1 className="font-display text-3xl sm:text-5xl uppercase tracking-widest text-[#14110F] dark:text-[#FDFBF7]">
            {isArabic ? 'الشحن وأسعار المحافظات' : 'Shipping & Governorate Rates'}
          </h1>
        </div>

        <div className="prose prose-sm font-body text-[#3A332D] dark:text-[#C8C0B7] leading-relaxed space-y-4 max-w-none">
          <p>
            {isArabic
              ? 'تُشحن جميع طلبات لوفينوس (L’VENUS) من مركز التوزيع الخاص بنا في القاهرة داخل عبوات فاخرة مؤمّنة ومكيّفة للحفاظ على جودة القطع والمنتجات. كل طرد يُختم يدوياً بالشمع العنابي الأصلي ويُرفق بشهادة أصالة.'
              : 'All L’VENUS orders are dispatched from our Cairo fulfillment vault in temperature-controlled, protective luxury packaging. Each parcel is hand-sealed with authentic burgundy wax and accompanied by a certificate of authenticity.'}
          </p>
          <p>
            <strong>{isArabic ? 'الشحن المجاني:' : 'Complimentary Delivery:'}</strong>{' '}
            {isArabic
              ? 'الطلبات التي تتجاوز 2,500 جنيه مصري تحصل على شحن مجاني لجميع محافظات مصر الـ 27.'
              : 'Orders exceeding 2,500 EGP qualify for complimentary white-glove courier shipping across all 27 Egyptian governorates.'}
          </p>
        </div>

        {/* Egyptian Governorates Table */}
        <div className="rounded-2xl border border-[#B08D57]/30 overflow-hidden bg-[#F2E6D5]/50 dark:bg-[#161210]">
          <table className={`w-full text-xs font-body ${isArabic ? 'text-right' : 'text-left'}`}>
            <thead className="bg-[#14110F] text-[#FBF8EE] font-display uppercase tracking-wider text-[11px]">
              <tr>
                <th className="p-4">{isArabic ? 'المحافظة' : 'Governorate'}</th>
                <th className="p-4">{isArabic ? 'الاسم بالإنجليزية' : 'Arabic'}</th>
                <th className="p-4">{isArabic ? 'مدة التوصيل المتوقعة' : 'Delivery ETA'}</th>
                <th className={`p-4 ${isArabic ? 'text-left' : 'text-right'}`}>
                  {isArabic ? 'رسوم الشحن' : 'Standard Fee'}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#B08D57]/20">
              {EGYPT_GOVERNORATES.map((gov) => (
                <tr key={gov.value} className="hover:bg-[#FBF8EE] dark:hover:bg-[#1E1815] transition-colors">
                  <td className="p-4 font-semibold text-[#14110F] dark:text-[#FDFBF7]">
                    {isArabic ? gov.name_ar : gov.name_en}
                  </td>
                  <td className="p-4 text-[#3A332D] dark:text-[#C8C0B7]">
                    {isArabic ? gov.name_en : gov.name_ar}
                  </td>
                  <td className="p-4 text-[#8C6E3D] dark:text-[#DFCA9B]">{gov.eta_days}</td>
                  <td className={`p-4 ${isArabic ? 'text-left' : 'text-right'} font-display font-bold text-[#6E1423] dark:text-[#DFCA9B]`}>
                    {gov.fee} {isArabic ? 'ج.م' : 'EGP'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="pt-4 text-center">
          <Link
            href={isArabic ? '/ar/shop' : '/shop'}
            className="inline-block px-8 py-3 rounded-full bg-[#14110F] dark:bg-[#6B1D2F] text-[#FBF8EE] font-display text-xs uppercase tracking-widest hover:bg-[#6E1423] dark:hover:bg-[#8A1D2E] transition-colors"
          >
            {isArabic ? 'العودة إلى المتجر' : 'Return to Shop'}
          </Link>
        </div>
      </div>
    </div>
  );
}
