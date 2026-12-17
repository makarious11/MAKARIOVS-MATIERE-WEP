import type { Metadata } from 'next';
import dynamic from 'next/dynamic';
import { getLocale } from 'next-intl/server';
import { HeroSection } from '@/components/home/HeroSection';
import { BrandStoryStrip } from '@/components/home/BrandStoryStrip';

const CollectionSection = dynamic(
  () => import('@/components/home/CollectionSection').then((m) => m.CollectionSection)
);
const LipGlossHomeFeature = dynamic(
  () => import('@/components/home/LipGlossHomeFeature').then((m) => m.LipGlossHomeFeature)
);
const CraftSection = dynamic(
  () => import('@/components/home/CraftSection').then((m) => m.CraftSection)
);
const NotesExplorer = dynamic(
  () => import('@/components/home/NotesExplorer').then((m) => m.NotesExplorer)
);
const ReviewsMarquee = dynamic(
  () => import('@/components/home/ReviewsMarquee').then((m) => m.ReviewsMarquee)
);
const FinalCTA = dynamic(
  () => import('@/components/home/FinalCTA').then((m) => m.FinalCTA)
);

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const isArabic = locale === 'ar';
  return {
    title: {
      absolute: isArabic ? 'لافينوس — L’VENUS' : 'L’VENUS',
    },
    description: isArabic
      ? 'لافينوس (L’VENUS) — دار فاخرة تجمع بين مستحضرات التجميل والليب جلوس والعطور النادرة والأزياء الراقية بلمسة مصرية وباريسية.'
      : 'L’VENUS — Crafted by Makarious. A luxury Maison uniting haute couture, accessories, beauty, and rare fragrances rooted in Egyptian heritage and Parisian elegance.',
  };
}

export default async function HomePage() {
  const locale = await getLocale();
  const isArabic = locale === 'ar';

  return (
    <div className="w-full">
      {/* 1. Immersive Hero (100vh) */}
      <HeroSection isArabic={isArabic} />

      {/* 2. Brand Story Strip with Side_profile */}
      <BrandStoryStrip isArabic={isArabic} />

      {/* 3. The 4 Extraits Collection (--ink background) */}
      <CollectionSection isArabic={isArabic} />

      {/* 3.5. Haute Cosmétique Lip Gloss 3D Showcase */}
      <LipGlossHomeFeature isArabic={isArabic} />

      {/* 4. Signature Craft & Apothecary Atelier */}
      <CraftSection isArabic={isArabic} />

      {/* 5. Interactive Ingredient Explorer */}
      <NotesExplorer isArabic={isArabic} />

      {/* 6. Testimonials Marquee */}
      <ReviewsMarquee isArabic={isArabic} />

      {/* 7. Final Wax Seal CTA */}
      <FinalCTA isArabic={isArabic} />
    </div>
  );
}
