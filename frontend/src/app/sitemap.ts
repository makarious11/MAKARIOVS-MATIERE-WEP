import { MetadataRoute } from 'next';
import { getServerCatalog } from '@/lib/serverDb';

export const dynamic = 'force-dynamic';

export default function sitemap(): MetadataRoute.Sitemap {
  const baseUrl = (process.env.NEXT_PUBLIC_SITE_URL || 'https://lvenus.com').replace(/\/+$/, '');
  const now = new Date();

  const staticPaths = [
    { path: '', priority: 1.0, freq: 'weekly' as const },
    { path: '/shop', priority: 0.95, freq: 'daily' as const },
    { path: '/lip-gloss', priority: 0.95, freq: 'weekly' as const },
    { path: '/quiz', priority: 0.85, freq: 'monthly' as const },
    { path: '/track', priority: 0.7, freq: 'monthly' as const },
    { path: '/wishlist', priority: 0.65, freq: 'monthly' as const },
    { path: '/story', priority: 0.8, freq: 'monthly' as const },
    { path: '/contact', priority: 0.75, freq: 'monthly' as const },
    { path: '/legal/shipping', priority: 0.5, freq: 'monthly' as const },
    { path: '/legal/returns', priority: 0.5, freq: 'monthly' as const },
    { path: '/legal/privacy', priority: 0.4, freq: 'monthly' as const },
    { path: '/legal/terms', priority: 0.4, freq: 'monthly' as const },
  ];

  const entries: MetadataRoute.Sitemap = [];

  for (const item of staticPaths) {
    const enUrl = `${baseUrl}${item.path}`;
    const arUrl = `${baseUrl}/ar${item.path}`;
    const alternates = {
      languages: {
        'en-US': enUrl,
        'ar-EG': arUrl,
      },
    };
    entries.push(
      { url: enUrl, lastModified: now, changeFrequency: item.freq, priority: item.priority, alternates },
      { url: arUrl, lastModified: now, changeFrequency: item.freq, priority: item.priority, alternates }
    );
  }

  const catalog = getServerCatalog().filter((p) => p.is_hidden !== true);
  for (const prod of catalog) {
    const enUrl = `${baseUrl}/product/${prod.slug}`;
    const arUrl = `${baseUrl}/ar/product/${prod.slug}`;
    const alternates = {
      languages: {
        'en-US': enUrl,
        'ar-EG': arUrl,
      },
    };
    entries.push(
      { url: enUrl, lastModified: now, changeFrequency: 'weekly', priority: 0.9, alternates },
      { url: arUrl, lastModified: now, changeFrequency: 'weekly', priority: 0.9, alternates }
    );
  }

  return entries;
}
