import { MetadataRoute } from 'next';

export default function robots(): MetadataRoute.Robots {
  const baseUrl = (process.env.NEXT_PUBLIC_SITE_URL || 'https://lvenus.com').replace(/\/+$/, '');

  return {
    rules: {
      userAgent: '*',
      allow: '/',
      disallow: [
        '/admin',
        '/ar/admin',
        '/api/',
        '/checkout',
        '/ar/checkout',
        '/account',
        '/ar/account',
        '/orders/',
        '/ar/orders/',
      ],
    },
    sitemap: `${baseUrl}/sitemap.xml`,
  };
}
