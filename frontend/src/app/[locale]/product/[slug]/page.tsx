import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { CANONICAL_PERFUMES } from '@/lib/catalog';
import { getServerProductBySlug } from '@/lib/serverDb';
import { ProductDetailClient } from '@/components/product/ProductDetailClient';

interface ProductPageProps {
  params: Promise<{ slug: string; locale?: string }>;
}

export async function generateMetadata({ params }: ProductPageProps): Promise<Metadata> {
  const { slug, locale } = await params;
  const isArabic = locale === 'ar';
  const baseUrl = (process.env.NEXT_PUBLIC_SITE_URL || 'https://lvenus.com').replace(/\/+$/, '');

  const product =
    getServerProductBySlug(slug) ||
    CANONICAL_PERFUMES.find((p) => p.slug === slug);

  if (!product || product.is_hidden) {
    return { title: isArabic ? 'المنتج غير موجود' : 'Product not found', robots: { index: false, follow: false } };
  }

  const lowestPrice = Math.min(...(product.variants?.map((v) => v.price) || [0]));
  const name = isArabic ? product.name_ar : product.name_en;
  const tagline = isArabic ? product.tagline_ar : product.tagline_en;
  const story = (isArabic ? product.story_ar : product.story_en) || tagline;
  const priceTag = lowestPrice > 0 ? (isArabic ? ` — يبدأ من ${lowestPrice} ج.م` : ` — From ${lowestPrice} EGP`) : '';

  const title = `${name}${priceTag}`;
  const description = `${tagline}. ${story}`.slice(0, 165);
  const ogImage = product.images?.bottle || product.images?.hero || '/images/products/packaging-mockup.jpg';
  const enUrl = `${baseUrl}/product/${product.slug}`;
  const arUrl = `${baseUrl}/ar/product/${product.slug}`;

  return {
    title,
    description,
    alternates: {
      canonical: isArabic ? arUrl : enUrl,
      languages: {
        'en-US': enUrl,
        'ar-EG': arUrl,
      },
    },
    openGraph: {
      type: 'website',
      title: `${name} — L’VENUS`,
      description,
      url: isArabic ? arUrl : enUrl,
      siteName: 'L’VENUS',
      locale: isArabic ? 'ar_EG' : 'en_US',
      images: [
        {
          url: ogImage,
          width: 1000,
          height: 1250,
          alt: name,
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title: `${name} — L’VENUS`,
      description,
      images: [ogImage],
    },
  };
}

export default async function ProductDetailPage({ params }: ProductPageProps) {
  const { slug, locale = 'en' } = await params;
  const initialProduct = getServerProductBySlug(slug) || null;
  const known = initialProduct || CANONICAL_PERFUMES.find((p) => p.slug === slug) || null;
  if (!known || known.is_hidden === true) {
    notFound();
  }

  return (
    <ProductDetailClient
      slug={slug}
      locale={locale}
      initialProduct={initialProduct && !initialProduct.is_hidden ? initialProduct : null}
    />
  );
}
