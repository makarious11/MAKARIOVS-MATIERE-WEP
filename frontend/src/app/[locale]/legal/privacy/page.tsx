import type { Metadata } from 'next';
import { getLocale } from 'next-intl/server';
import { LegalPageShell } from '@/components/legal/LegalPageShell';
import { SUPPORT_EMAIL } from '@/lib/constants';

export async function generateMetadata(): Promise<Metadata> {
  const isArabic = (await getLocale()) === 'ar';
  return {
    title: isArabic ? 'سياسة الخصوصية' : 'Privacy Policy',
    description: isArabic
      ? 'كيف تجمع لافينوس بياناتك وتحميها وتستخدمها.'
      : 'How L’VENUS collects, protects and uses your data.',
  };
}

export default async function PrivacyPolicyPage() {
  const isArabic = (await getLocale()) === 'ar';

  const sections = isArabic
    ? [
        {
          title: 'البيانات التي نجمعها',
          body: [
            'عند إتمام الطلب نجمع: الاسم، رقم الهاتف، البريد الإلكتروني (اختياري)، عنوان الشحن، وبيانات الدفع المرجعية (رقم العملية/المحفظة).',
            'نجمع بيانات تصفح تقنية مجهولة (الصفحات، نوع الجهاز) لتحسين تجربتك وقياس أداء الإعلانات.',
          ],
        },
        {
          title: 'كيف نستخدم بياناتك',
          body: [
            'لتجهيز طلبك وشحنه، وإبلاغك بحالته، والتحقق من الدفع، وخدمة العملاء.',
            'لإرسال عروض النشرة البريدية فقط إذا اشتركت بنفسك، ويمكنك إلغاء الاشتراك في أي وقت.',
          ],
        },
        {
          title: 'ملفات الكوكيز وأدوات القياس',
          body: [
            'قد نستخدم Meta Pixel وTikTok Pixel وGoogle Analytics وMicrosoft Clarity لقياس الأداء وعرض إعلانات أنسب لك. لا نشارك معهم بياناتك الشخصية الحساسة.',
          ],
        },
        {
          title: 'الحماية والاحتفاظ بالبيانات',
          body: [
            'نحمي بياناتك بتشفير الاتصال (HTTPS) وتجزئة كلمات المرور وسياسات وصول صارمة للإدارة. لا نبيع بياناتك لأي طرف ثالث.',
            'نحتفظ بالبيانات المدة اللازمة لإتمام الطلبات والالتزامات القانونية والمحاسبية.',
          ],
        },
        {
          title: 'حقوقك',
          body: [
            `يمكنك طلب نسخة من بياناتك أو تعديلها أو حذفها بمراسلتنا على ${SUPPORT_EMAIL} أو عبر واتساب، وسنستجيب خلال 7 أيام عمل.`,
          ],
        },
      ]
    : [
        {
          title: 'Data we collect',
          body: [
            'At checkout we collect: name, phone number, optional email, delivery address, and payment reference details (transaction / wallet reference).',
            'We collect anonymous technical browsing data (pages, device type) to improve your experience and measure ad performance.',
          ],
        },
        {
          title: 'How we use your data',
          body: [
            'To prepare and ship your order, keep you informed, verify payment, and provide customer support.',
            'To send newsletters only if you subscribed yourself; you can unsubscribe at any time.',
          ],
        },
        {
          title: 'Cookies and measurement tools',
          body: [
            'We may use Meta Pixel, TikTok Pixel, Google Analytics and Microsoft Clarity to measure performance and show you more relevant ads. We do not share sensitive personal data with them.',
          ],
        },
        {
          title: 'Security and retention',
          body: [
            'We protect your data with encrypted connections (HTTPS), hashed credentials and strict admin access controls. We never sell your data to third parties.',
            'We retain data for as long as needed to fulfil orders and meet legal and accounting obligations.',
          ],
        },
        {
          title: 'Your rights',
          body: [
            `You may request a copy, correction or deletion of your data by contacting ${SUPPORT_EMAIL} or WhatsApp. We respond within 7 business days.`,
          ],
        },
      ];

  return (
    <LegalPageShell
      isArabic={isArabic}
      eyebrow={isArabic ? 'خصوصيتك أمانة' : 'Your privacy matters'}
      title={isArabic ? 'سياسة الخصوصية' : 'Privacy Policy'}
      updated={isArabic ? 'آخر تحديث: ديسمبر 2026' : 'Last updated: December 2026'}
      intro={
        isArabic
          ? 'نحترم خصوصيتك في لافينوس (L’VENUS). توضح هذه الصفحة بشفافية ما نجمعه ولماذا وكيف نحميه.'
          : 'At L’VENUS we respect your privacy. This page explains transparently what we collect, why, and how we protect it.'
      }
      sections={sections}
    />
  );
}
