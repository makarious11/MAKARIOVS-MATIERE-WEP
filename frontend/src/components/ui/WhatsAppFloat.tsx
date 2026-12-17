'use client';

import React from 'react';
import { usePathname } from 'next/navigation';
import { MessageCircle } from 'lucide-react';
import { isAdminRoute, WHATSAPP_NUMBER } from '@/lib/constants';

const PRODUCT_NAMES: Record<string, { ar: string; en: string }> = {
  'lip-gloss': { ar: 'ليب جلوس لافينوس', en: 'L’VENUS Lip Gloss' },
};

export const WhatsAppFloat: React.FC = () => {
  const pathname = usePathname() || '/';
  if (isAdminRoute(pathname)) return null;
  if (/\/(checkout|cart)(\/|$)/.test(pathname)) return null;

  const isArabic = pathname.startsWith('/ar');
  const segs = pathname.replace(/^\/ar/, '').split('/').filter(Boolean);
  const slug = segs[0] === 'product' ? segs[1] : segs[0] === 'lip-gloss' ? 'lip-gloss' : '';
  const known = slug ? PRODUCT_NAMES[slug] : undefined;
  const productLabel = known ? (isArabic ? known.ar : known.en) : slug ? slug.replace(/-/g, ' ') : '';

  const text = productLabel
    ? isArabic
      ? `أهلاً لافينوس، عايزة أستفسر عن: ${productLabel}`
      : `Hello L’VENUS, I'd like to ask about: ${productLabel}`
    : isArabic
    ? 'أهلاً لافينوس، عايزة أستفسر عن المنتجات'
    : "Hello L’VENUS, I'd like to ask about your products";

  return (
    <a
      href={`https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(text)}`}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={isArabic ? 'تواصل معنا على واتساب' : 'Chat with us on WhatsApp'}
      className="fixed bottom-24 left-4 sm:bottom-6 sm:left-6 z-[45] w-12 h-12 rounded-full bg-[#25D366] text-white shadow-xl shadow-black/30 flex items-center justify-center hover:scale-105 active:scale-95 transition-transform"
    >
      <MessageCircle size={24} />
    </a>
  );
};
