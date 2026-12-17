import { NextResponse } from 'next/server';
import { getServerCatalog } from '@/lib/serverDb';

export const dynamic = 'force-dynamic';

function csvCell(val: unknown): string {
  const s = String(val ?? '').replace(/\r?\n/g, ' ').trim();
  return `"${s.replace(/"/g, '""')}"`;
}

/**
 * Public Meta Commerce Manager / TikTok Catalog / Google Merchant CSV Product Feed.
 * Plug `https://your-domain.com/api/v1/feed/products` directly into Meta & TikTok Ads.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const lang = url.searchParams.get('lang') === 'ar' ? 'ar' : 'en';
  const baseUrl = (process.env.NEXT_PUBLIC_SITE_URL || url.origin).replace(/\/+$/, '');

  const catalog = getServerCatalog().filter((p) => p.is_hidden !== true);

  const header = [
    'id',
    'title',
    'description',
    'availability',
    'condition',
    'price',
    'link',
    'image_link',
    'brand',
    'google_product_category',
    'item_group_id',
  ];

  const rows: string[][] = [];

  for (const prod of catalog) {
    const prodPath = lang === 'ar' ? `/ar/product/${prod.slug}` : `/product/${prod.slug}`;
    const link = `${baseUrl}${prodPath}`;
    const rawImg = prod.images?.bottle || prod.images?.hero || '/images/products/packaging-mockup.jpg';
    const imageLink = rawImg.startsWith('http') ? rawImg : `${baseUrl}${rawImg.startsWith('/') ? '' : '/'}${rawImg}`;
    const baseTitle = lang === 'ar' ? prod.name_ar || prod.name_en : prod.name_en;
    const desc = (lang === 'ar' ? prod.story_ar || prod.tagline_ar : prod.story_en || prod.tagline_en) || baseTitle;
    const isBeauty = prod.category_slug === 'beauty' || prod.slug.includes('lip-gloss') || prod.slug.includes('elixir');
    const googleCategory = isBeauty ? 'Health & Beauty > Personal Care > Cosmetics > Makeup > Lip Makeup > Lip Gloss' : 'Health & Beauty > Personal Care > Cosmetics > Perfume & Cologne';

    for (const v of prod.variants || []) {
      const id = v.sku || `${prod.slug}-${v.size_ml || v.id}`;
      const variantLabel = v.name_en || (v.size_ml ? `${v.size_ml}ml` : '');
      const title = variantLabel ? `${baseTitle} — ${variantLabel}` : baseTitle;
      const availability = (v.stock ?? 0) > 0 ? 'in stock' : 'out of stock';
      const price = `${Number(v.price || 0).toFixed(2)} EGP`;

      rows.push([
        id,
        title.slice(0, 150),
        desc.slice(0, 5000),
        availability,
        'new',
        price,
        link,
        imageLink,
        "L'VENUS",
        googleCategory,
        prod.slug,
      ]);
    }
  }

  const csv = '\ufeff' + [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n');

  return new NextResponse(csv, {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'inline; filename="lvenus-catalog-feed.csv"',
      'Cache-Control': 'public, max-age=300',
    },
  });
}
