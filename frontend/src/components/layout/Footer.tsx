'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ArrowRight, CheckCircle2 } from 'lucide-react';
import { WaxSeal } from '@/components/ui/WaxSeal';
import { BotanicalPattern } from '@/components/ui/BotanicalPattern';
import { isAdminRoute } from '@/lib/constants';

export const Footer: React.FC = () => {
  const pathname = usePathname();
  const isArabic = pathname ? pathname.startsWith('/ar') : false;
  const [email, setEmail] = useState('');
  const [subscribed, setSubscribed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [showLipGlossLink, setShowLipGlossLink] = useState(false);

  useEffect(() => {
    let active = true;
    Promise.all([
      fetch('/api/v1/categories', { cache: 'no-store' }).then((r) => r.json()).catch(() => null),
      fetch('/api/v1/products', { cache: 'no-store' }).then((r) => r.json()).catch(() => null),
    ]).then(([catJson, prodJson]) => {
      if (!active) return;
      const activeCats: Array<{ slug: string; is_active?: boolean }> = Array.isArray(catJson?.data) ? catJson.data : [];
      const soinActive = catJson === null || activeCats.some((c) => c.slug === 'soin' && c.is_active !== false);
      const visibleProds: Array<{ slug: string; category_slug?: string; product_type?: string; is_hidden?: boolean }> = Array.isArray(prodJson?.data) ? prodJson.data : [];
      const hasLipGloss =
        prodJson === null ||
        visibleProds.some(
          (p) =>
            p.is_hidden !== true &&
            (p.category_slug === 'soin' || p.product_type === 'lipgloss' || p.slug.startsWith('lip-gloss') || p.slug === 'elixir-levres-satine')
        );
      setShowLipGlossLink(soinActive && hasLipGloss);
    });
    return () => {
      active = false;
    };
  }, []);

  const changeLanguage = (newLocale: 'en' | 'ar') => {
    try {
      document.cookie = `NEXT_LOCALE=${newLocale}; path=/; max-age=31536000; SameSite=Lax`;
    } catch {}

    const currentPath = typeof window !== 'undefined' ? window.location.pathname : (pathname || '/');
    let nextPath = '/';

    if (newLocale === 'ar') {
      if (currentPath.startsWith('/ar')) {
        nextPath = currentPath;
      } else {
        nextPath = currentPath === '/' ? '/ar' : `/ar${currentPath}`;
      }
    } else {
      if (currentPath.startsWith('/ar')) {
        nextPath = currentPath.replace(/^\/ar(\/|$)/, '$1') || '/';
      } else {
        nextPath = currentPath;
      }
    }

    if (typeof window !== 'undefined') {
      window.location.assign(nextPath);
    }
  };

  const handleSubscribe = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email) return;
    setLoading(true);
    try {
      await fetch('/api/v1/newsletter', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      setSubscribed(true);
      setEmail('');
    } catch {
      setSubscribed(true);
    } finally {
      setLoading(false);
    }
  };

  // Hide storefront footer on dedicated Admin Console routes
  if (isAdminRoute(pathname)) return null;

  return (
    <footer className="relative bg-[#0D0A08] text-[#FDFBF7] overflow-hidden pt-24 pb-14 border-t border-[#B08D57]/25">
      {/* Background botanical engraving at 5% opacity */}
      <BotanicalPattern inverted opacity={0.05} />

      {/* Subtle Mystical Snake Watermark in Footer */}
      <div className="absolute right-10 bottom-10 w-44 h-auto opacity-10 pointer-events-none select-none">
        <img src="/brand/Snake.svg" alt="" aria-hidden="true" loading="lazy" decoding="async" className="w-full h-auto brightness-0 invert" />
      </div>

      <div className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        {/* Top Section: Grand Wordmark + Venus Wax Seal */}
        <div className="flex flex-col md:flex-row items-start md:items-end justify-between border-b border-[#B08D57]/20 pb-16 gap-8">
          <div className="max-w-2xl">
            <span className="font-display text-xs tracking-[0.3em] text-[#B08D57] uppercase block mb-3 font-medium">
              {isArabic ? 'دار الأناقة والفخامة — القاهرة · باريس' : 'MAISON DE LUXE — LE CAIRE · PARIS'}
            </span>
            <div className="flex items-center gap-4">
              <img
                src="/brand/VINUS_LOSO.svg"
                alt="L'VENUS"
                loading="lazy"
                decoding="async"
                className="w-16 h-16 sm:w-20 sm:h-20 brightness-0 invert object-contain shrink-0"
              />
              <h2
                className="text-4xl sm:text-6xl md:text-7xl uppercase leading-none text-[#FDFBF7]"
                style={{
                  fontFamily: isArabic ? "'Noto Naskh Arabic', serif" : "'Cormorant Garamond', Georgia, serif",
                  letterSpacing: isArabic ? '0.04em' : '0.1em',
                  fontWeight: 300,
                }}
              >
                {isArabic ? 'لافينوس' : "L’VENUS"}
              </h2>
            </div>
            <p
              className="text-lg sm:text-xl text-[#B08D57] mt-3 italic"
              style={{ fontFamily: isArabic ? "'Amiri', serif" : "'Pinyon Script', cursive" }}
            >
              {isArabic ? 'أزياء فاخرة، تجميل وعطور — بإتقان مكاريوس' : 'Haute Couture, Beauty & Parfums — Crafted by Makarious'}
            </p>
          </div>

          <div className="flex items-center gap-4 shrink-0">
            <WaxSeal size={76} rotating />
          </div>
        </div>

        {/* Middle Section: Columns & Newsletter */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-12 py-16 border-b border-[#B08D57]/20">
          {/* Col 1: Brand philosophy */}
          <div className="md:col-span-4 space-y-4">
            <h4 className="font-display text-xs tracking-[0.25em] text-[#B08D57] uppercase font-semibold">
              {isArabic ? 'فلسفة الدار' : 'The Philosophy'}
            </h4>
            <p
              className="text-sm text-[#FDFBF7]/70 leading-relaxed max-w-sm"
              style={{ fontFamily: isArabic ? "'Amiri', serif" : "'EB Garamond', Georgia, serif" }}
            >
              {isArabic
                ? 'دار فخامة مستقلة تجمع بين الأناقة المصرية الأصيلة ودقة دور الأزياء الباريسية الرفيعة؛ تقدم تشكيلة متكاملة من الأزياء الراقية، الإكسسوارات، مستحضرات التجميل، والعطور النادرة.'
                : 'An independent luxury Maison bridging Egyptian heritage with the quiet elegance of Parisian haute couture — uniting bespoke fashion, accessories, beauty, and rare Extraits de Parfum.'}
            </p>
          </div>

          {/* Col 2: Navigation Links (Canonical 4 perfumes) */}
          <div className="md:col-span-2 space-y-4">
            <h4 className="font-display text-xs tracking-[0.25em] text-[#B08D57] uppercase font-semibold">
              {isArabic ? 'المجموعة' : 'The Extraits'}
            </h4>
            <ul className="space-y-2.5 font-display text-xs uppercase tracking-wider text-[#FDFBF7]/80">
              <li>
                <Link href={isArabic ? '/ar/product/la-fleur-du-nil' : '/product/la-fleur-du-nil'} className="hover:text-[#B08D57] transition-colors">
                  {isArabic ? 'زهرة النيل' : 'La Fleur du Nil'}
                </Link>
              </li>
              <li>
                <Link href={isArabic ? '/ar/product/ambre-dalexandrie' : '/product/ambre-dalexandrie'} className="hover:text-[#B08D57] transition-colors">
                  {isArabic ? 'عنبر الإسكندرية' : "Ambre d'Alexandrie"}
                </Link>
              </li>
              <li>
                <Link href={isArabic ? '/ar/product/bois-de-louxor' : '/product/bois-de-louxor'} className="hover:text-[#B08D57] transition-colors">
                  {isArabic ? 'خشب الأقصر' : 'Bois de Louxor'}
                </Link>
              </li>
              <li>
                <Link href={isArabic ? '/ar/product/al-oud-al-aswad' : '/product/al-oud-al-aswad'} className="hover:text-[#B08D57] transition-colors">
                  {isArabic ? 'العود الأسود' : 'Al Oud Al Aswad'}
                </Link>
              </li>
              <li>
                <Link href={isArabic ? '/ar/product/coffret-decouverte' : '/product/coffret-decouverte'} className="text-[#B08D57] hover:text-[#DFCA9B] font-semibold transition-colors">
                  {isArabic ? 'بوكس التجربة' : 'Le Coffret Découverte'}
                </Link>
              </li>
              {showLipGlossLink && (
                <li>
                  <Link href={isArabic ? '/ar/lip-gloss' : '/lip-gloss'} className="text-[#E8A5B2] hover:text-white font-semibold transition-colors">
                    {isArabic ? 'ليب جلوس لافينوس' : 'L’VENUS Lip Gloss'}
                  </Link>
                </li>
              )}
            </ul>
          </div>

          {/* Col 3: Maison */}
          <div className="md:col-span-2 space-y-4">
            <h4 className="font-display text-xs tracking-[0.25em] text-[#B08D57] uppercase font-semibold">
              {isArabic ? 'الدار' : 'The Maison'}
            </h4>
            <ul className="space-y-2.5 font-display text-xs uppercase tracking-wider text-[#FDFBF7]/80">
              <li>
                <Link href={isArabic ? '/ar/story' : '/story'} className="hover:text-[#B08D57] transition-colors">
                  {isArabic ? 'قصة الدار' : 'Story'}
                </Link>
              </li>
              <li>
                <Link href={isArabic ? '/ar/shop' : '/shop'} className="hover:text-[#B08D57] transition-colors">
                  {isArabic ? 'المتجر' : 'Shop'}
                </Link>
              </li>
              <li>
                <Link href={isArabic ? '/ar/contact' : '/contact'} className="hover:text-[#B08D57] transition-colors">
                  {isArabic ? 'تواصل معنا' : 'Contact'}
                </Link>
              </li>
              <li>
                <Link href={isArabic ? '/ar/account' : '/account'} className="hover:text-[#B08D57] transition-colors">
                  {isArabic ? 'حساب العميل' : 'Account'}
                </Link>
              </li>
            </ul>
          </div>

          {/* Col 4: Newsletter */}
          <div className="md:col-span-4 space-y-4">
            <h4 className="font-display text-xs tracking-[0.25em] text-[#B08D57] uppercase font-semibold">
              {isArabic ? 'النشرة البريدية' : 'The Gazette'}
            </h4>
            <p className="text-xs text-[#FDFBF7]/70 leading-relaxed font-body">
              {isArabic
                ? 'اشتركي عشان يوصلك أول بأول العروض الجديدة والإصدارات المحدودة.'
                : 'Receive private notifications for limited vintage bottle releases and seasonal botanical harvests.'}
            </p>

            {subscribed ? (
              <div className="flex items-center gap-2 text-xs text-[#B08D57] p-3 rounded-xl bg-[#1B1612] border border-[#B08D57]/30">
                <CheckCircle2 size={16} />
                <span>{isArabic ? 'تم الاشتراك في النشرة الخاصة بنجاح.' : 'You are now entered into our private ledger.'}</span>
              </div>
            ) : (
              <form onSubmit={handleSubscribe} className="flex gap-2">
                <input
                  type="email"
                  required
                  placeholder={isArabic ? 'بريدك الإلكتروني' : 'Enter your email'}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="flex-1 px-4 py-2.5 rounded-full bg-[#1B1612] border border-[#B08D57]/35 text-xs text-[#FDFBF7] placeholder-[#FDFBF7]/40 focus:outline-none focus:border-[#B08D57]"
                />
                <button
                  type="submit"
                  disabled={loading}
                  className="px-5 py-2.5 rounded-full bg-[#6B1D2F] hover:bg-[#8A1D2E] text-[#FDFBF7] text-xs font-display uppercase tracking-widest transition-colors cursor-pointer flex items-center justify-center shrink-0 border border-[#B08D57]/40 shadow-md"
                >
                  <ArrowRight size={14} className={isArabic ? 'rotate-180' : ''} />
                </button>
              </form>
            )}
          </div>
        </div>

        {/* Bottom Bar: Copyright & Location */}
        <div className="flex flex-col sm:flex-row items-center justify-between pt-10 pb-8 sm:pb-2 text-xs text-[#FDFBF7]/50 gap-4">
          <p>
            {isArabic ? (
              <>
                <span dir="ltr" className="ltr-isolate">© {new Date().getFullYear()}</span>{' '}
                دار لافينوس للأناقة والفخامة. جميع الحقوق محفوظة.
              </>
            ) : (
              <span dir="ltr" className="ltr-isolate">
                © {new Date().getFullYear()} L’VENUS Maison de Luxe. All rights reserved.
              </span>
            )}
          </p>

          <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2">
            <button
              onClick={() => changeLanguage(isArabic ? 'en' : 'ar')}
              className="hover:text-[#B08D57] transition-colors cursor-pointer uppercase font-display tracking-widest text-[11px]"
            >
              {isArabic ? 'English' : 'العربية'}
            </button>
            <span className="text-[#B08D57]/40">·</span>
            <Link href={isArabic ? '/ar/legal/shipping' : '/legal/shipping'} className="hover:text-[#B08D57] transition-colors">
              {isArabic ? 'الشحن والتوصيل' : 'Shipping'}
            </Link>
            <span className="text-[#B08D57]/40">·</span>
            <Link href={isArabic ? '/ar/legal/returns' : '/legal/returns'} className="hover:text-[#B08D57] transition-colors">
              {isArabic ? 'سياسة الإرجاع' : 'Returns'}
            </Link>
            <span className="text-[#B08D57]/40">·</span>
            <Link href={isArabic ? '/ar/legal/privacy' : '/legal/privacy'} className="hover:text-[#B08D57] transition-colors">
              {isArabic ? 'الخصوصية' : 'Privacy'}
            </Link>
            <span className="text-[#B08D57]/40">·</span>
            <Link href={isArabic ? '/ar/legal/terms' : '/legal/terms'} className="hover:text-[#B08D57] transition-colors">
              {isArabic ? 'الشروط' : 'Terms'}
            </Link>
          </div>
        </div>
      </div>
    </footer>
  );
};
