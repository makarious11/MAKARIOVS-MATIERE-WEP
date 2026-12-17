import type { Metadata } from 'next';
import { getLocale } from 'next-intl/server';
import { LegalPageShell } from '@/components/legal/LegalPageShell';
import { FREE_SHIPPING_THRESHOLD_EGP, SUPPORT_EMAIL } from '@/lib/constants';

export async function generateMetadata(): Promise<Metadata> {
  const isArabic = (await getLocale()) === 'ar';
  return {
    title: isArabic ? 'الشروط والأحكام' : 'Terms & Conditions',
    description: isArabic
      ? 'شروط استخدام موقع لافينوس والشراء منه.'
      : 'Terms of using and purchasing from L’VENUS.',
  };
}

export default async function TermsPage() {
  const isArabic = (await getLocale()) === 'ar';

  const sections = isArabic
    ? [
        {
          title: 'الطلبات والأسعار',
          body: [
            'جميع الأسعار بالجنيه المصري وقد تتغير دون إشعار مسبق. السعر المعتمد هو السعر الظاهر وقت تأكيد الطلب ويُحسب على خوادمنا.',
            'تأكيد الطلب يخضع لتوفر المخزون والتحقق من الدفع. نحتفظ بحق إلغاء أي طلب مشتبه به مع رد المبلغ كاملاً.',
          ],
        },
        {
          title: 'الدفع',
          body: [
            'نقبل الدفع عند الاستلام، إنستا باي، فودافون كاش، وبطاقات الدفع عبر بوابة معتمدة. الدفع بالتحويل يتطلب إرفاق إيصال واضح ومطابقة المبلغ.',
          ],
        },
        {
          title: 'الشحن',
          body: [
            `الشحن مجاني للطلبات التي تبلغ ${FREE_SHIPPING_THRESHOLD_EGP} ج.م أو أكثر. مدة التوصيل المتوقعة 1–3 أيام عمل داخل المدن الكبرى، وقد تزيد للمحافظات البعيدة.`,
          ],
        },
        {
          title: 'الاستبدال والاسترجاع',
          body: [
            'تخضع طلبات الاسترجاع لصفحة سياسة الإرجاع، مع الحفاظ على ختم المنتج وعبوته في حالتها الأصلية بسبب طبيعة مستحضرات التجميل والعطور.',
          ],
        },
        {
          title: 'الملكية الفكرية',
          body: [
            'كل المحتوى والصور والشعارات والتصاميم ملك لـ لافينوس ولا يجوز استخدامها تجارياً دون إذن كتابي.',
          ],
        },
        {
          title: 'التواصل',
          body: [`لأي استفسار: ${SUPPORT_EMAIL} أو واتساب الدعم.`],
        },
      ]
    : [
        {
          title: 'Orders and pricing',
          body: [
            'All prices are in Egyptian Pounds and may change without notice. The binding price is the one shown at order confirmation, calculated on our servers.',
            'Order confirmation is subject to stock availability and payment verification. We reserve the right to cancel suspicious orders with a full refund.',
          ],
        },
        {
          title: 'Payment',
          body: [
            'We accept Cash on Delivery, InstaPay, Vodafone Cash, and cards via an authorized gateway. Transfer payments require a clear receipt and a matching amount.',
          ],
        },
        {
          title: 'Shipping',
          body: [
            `Shipping is free for orders of ${FREE_SHIPPING_THRESHOLD_EGP} EGP or more. Expected delivery is 1–3 business days in major cities, longer for remote governorates.`,
          ],
        },
        {
          title: 'Returns and exchanges',
          body: [
            'Returns are governed by our Returns Policy. Products must keep their seal and packaging in original condition due to the nature of beauty and fragrance products.',
          ],
        },
        {
          title: 'Intellectual property',
          body: [
            'All content, images, logos and designs belong to L’VENUS and may not be used commercially without written permission.',
          ],
        },
        {
          title: 'Contact',
          body: [`For any inquiry: ${SUPPORT_EMAIL} or our WhatsApp support.`],
        },
      ];

  return (
    <LegalPageShell
      isArabic={isArabic}
      eyebrow={isArabic ? 'اتفاقية واضحة' : 'Clear agreement'}
      title={isArabic ? 'الشروط والأحكام' : 'Terms & Conditions'}
      updated={isArabic ? 'آخر تحديث: ديسمبر 2026' : 'Last updated: December 2026'}
      intro={
        isArabic
          ? 'باستخدامك موقع لافينوس وإتمام الشراء منه فأنت توافق على الشروط التالية.'
          : 'By using L’VENUS and placing an order you agree to the following terms.'
      }
      sections={sections}
    />
  );
}
