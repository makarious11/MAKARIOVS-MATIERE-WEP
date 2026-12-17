import { NextResponse } from 'next/server';
import { getServerCatalog, getServerCategories, saveServerProduct, deleteServerProduct } from '@/lib/serverDb';
import { withSentinel } from '@/lib/sentinel';
import {
  isSafeAssetUrl,
  requireAdmin,
  sanitizeSlug,
  sanitizeText,
  verifyAdminFromRequest,
} from '@/lib/security';

export const dynamic = 'force-dynamic';

export const GET = withSentinel('/api/v1/products', 'backend', async (request: Request) => {
  try {
    const { searchParams } = new URL(request.url);
    const family = searchParams.get('family');
    const sort = searchParams.get('sort');
    const requestedHidden = searchParams.get('include_hidden') === 'true';

    // Only authenticated Admins can inspect hidden products
    const includeHidden = requestedHidden && verifyAdminFromRequest(request).authenticated;

    let list = getServerCatalog();

    if (!includeHidden) {
      const inactiveCategorySlugs = new Set(
        getServerCategories()
          .filter((c) => c.is_active === false)
          .map((c) => c.slug)
      );
      list = list.filter(
        (p) => p.is_hidden !== true && !inactiveCategorySlugs.has(p.category_slug || 'parfums')
      );
    }

    if (family && family !== 'all') {
      list = list.filter((p) => p.family && p.family.toLowerCase() === family.toLowerCase());
    }

    if (sort === 'price_asc') {
      list.sort((a, b) => (a.variants?.[0]?.price || 0) - (b.variants?.[0]?.price || 0));
    } else if (sort === 'price_desc') {
      list.sort((a, b) => (b.variants?.[0]?.price || 0) - (a.variants?.[0]?.price || 0));
    }

    return NextResponse.json({
      data: list,
      meta: { total: list.length },
    });
  } catch (err) {
    throw err;
  }
});

export async function POST(request: Request) {
  const denied = requireAdmin(request, 'Save Product');
  if (denied) return denied;

  try {
    const body = await request.json();
    if (!body || !body.name_en || !body.name_ar) {
      return NextResponse.json({ message: 'Product name in Arabic & English is required' }, { status: 422 });
    }

    const cleanSlug = sanitizeSlug(body.slug || body.name_en);
    if (!cleanSlug) {
      return NextResponse.json({ message: 'Valid product slug is required' }, { status: 422 });
    }

    const fallbackImg = '/images/products/la-fleur-du-nil-bottle.jpg';
    const rawImages = body.images || {};
    const safeImages = {
      hero: isSafeAssetUrl(rawImages.hero) ? rawImages.hero.trim() : fallbackImg,
      bottle: isSafeAssetUrl(rawImages.bottle) ? rawImages.bottle.trim() : fallbackImg,
      box: isSafeAssetUrl(rawImages.box) ? rawImages.box.trim() : '/images/products/packaging-mockup.jpg',
      lifestyle: isSafeAssetUrl(rawImages.lifestyle) ? rawImages.lifestyle.trim() : '/images/brand/NEW_brand-identity.png',
      texture: isSafeAssetUrl(rawImages.texture) ? rawImages.texture.trim() : '/images/brand/NEW_brand-identity.png',
    };

    const safeVariants = Array.isArray(body.variants)
      ? body.variants.map((v: any, idx: number) => ({
          id: Number(v.id) || Date.now() + idx,
          name_en: sanitizeText(v.name_en || `${v.size_ml || 50} ml`, 80),
          name_ar: sanitizeText(v.name_ar || `${v.size_ml || 50} مل`, 80),
          size_ml: Math.max(1, Math.min(5000, Number(v.size_ml) || 50)),
          price: Math.max(1, Number(v.price) || 1000),
          compare_at_price: v.compare_at_price ? Math.max(1, Number(v.compare_at_price)) : null,
          sku: sanitizeText(v.sku || `${cleanSlug}-${v.size_ml || 50}`, 50),
          stock: Number.isFinite(Number(v.stock)) ? Math.max(0, Number(v.stock)) : 0,
          is_default: Boolean(v.is_default || idx === 0),
        }))
      : [];

    if (safeVariants.length === 0) {
      return NextResponse.json({ message: 'At least one valid product variant is required' }, { status: 422 });
    }

    const sanitizeNotes = (arr: unknown, fallback: string[]) =>
      Array.isArray(arr)
        ? arr.slice(0, 20).map((s) => sanitizeText(s, 80)).filter(Boolean)
        : fallback;

    const sanitizeCallout = (obj: any, defEn: string, defAr: string) => ({
      en: sanitizeText(obj?.en || defEn, 120),
      ar: sanitizeText(obj?.ar || defAr, 120),
    });

    const allowedFamilies = new Set(['floral', 'woody', 'amber', 'oud', 'botanical', 'coffret']);
    const allowedTypes = new Set(['perfume', 'skincare', 'makeup', 'couture', 'accessory', 'coffret', 'mist', 'lipgloss']);
    const allowedGenders = new Set(['Feminine', 'Masculine', 'Unisex']);

    const safeReviews = Array.isArray(body.reviews)
      ? body.reviews.slice(0, 100).map((r: any, idx: number) => ({
          id: Number(r.id) || Date.now() + idx,
          name: sanitizeText(r.name || 'Patron', 80),
          rating: Math.min(5, Math.max(1, Number(r.rating) || 5)),
          date: sanitizeText(r.date || new Date().toISOString().split('T')[0], 30),
          body_en: sanitizeText(r.body_en || '', 1000),
          body_ar: sanitizeText(r.body_ar || '', 1000),
        }))
      : [];

    const sanitizedProduct = {
      id: Number(body.id) || Date.now(),
      slug: cleanSlug,
      category_slug: sanitizeSlug(body.category_slug) || 'parfums',
      product_type: (allowedTypes.has(body.product_type) ? body.product_type : 'perfume') as any,
      shade_hex: typeof body.shade_hex === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(body.shade_hex.trim()) ? body.shade_hex.trim() : undefined,
      shade_name_en: body.shade_name_en ? sanitizeText(body.shade_name_en, 80) : undefined,
      shade_name_ar: body.shade_name_ar ? sanitizeText(body.shade_name_ar, 80) : undefined,
      name_en: sanitizeText(body.name_en, 120),
      name_ar: sanitizeText(body.name_ar, 120),
      tagline_en: sanitizeText(body.tagline_en, 240),
      tagline_ar: sanitizeText(body.tagline_ar, 240),
      story_en: sanitizeText(body.story_en, 2500),
      story_ar: sanitizeText(body.story_ar, 2500),
      details_en: body.details_en ? sanitizeText(body.details_en, 2500) : undefined,
      details_ar: body.details_ar ? sanitizeText(body.details_ar, 2500) : undefined,
      ingredients_text_en: body.ingredients_text_en ? sanitizeText(body.ingredients_text_en, 1500) : undefined,
      ingredients_text_ar: body.ingredients_text_ar ? sanitizeText(body.ingredients_text_ar, 1500) : undefined,
      family: (allowedFamilies.has(body.family) ? body.family : 'floral') as any,
      family_en: sanitizeText(body.family_en || 'Floral', 80),
      family_ar: sanitizeText(body.family_ar || 'زهري', 80),
      concentration: sanitizeText(body.concentration || 'Extrait de Parfum', 80),
      gender_vibe: (allowedGenders.has(body.gender_vibe) ? body.gender_vibe : 'Unisex') as any,
      longevity: Math.min(10, Math.max(1, Number(body.longevity) || 9)),
      sillage: Math.min(10, Math.max(1, Number(body.sillage) || 8)),
      intensity: Math.min(10, Math.max(1, Number(body.intensity) || 8)),
      top_notes_en: sanitizeNotes(body.top_notes_en, ['Botanical Notes']),
      top_notes_ar: sanitizeNotes(body.top_notes_ar, ['مكونات نباتية']),
      heart_notes_en: sanitizeNotes(body.heart_notes_en, ['Floral Heart']),
      heart_notes_ar: sanitizeNotes(body.heart_notes_ar, ['قلب زهري']),
      base_notes_en: sanitizeNotes(body.base_notes_en, ['Velvet Base']),
      base_notes_ar: sanitizeNotes(body.base_notes_ar, ['قاعدة فاخرة']),
      callout_top: sanitizeCallout(body.callout_top, 'Hand-Selected Notes', 'مكونات منتقاة بعناية'),
      callout_cap: sanitizeCallout(body.callout_cap, 'Artisanal Presentation Cap', 'غطاء فاخر مصقول'),
      callout_seal: sanitizeCallout(body.callout_seal, 'Burgundy Wax Stamp', 'ختم الشمع البرغندي'),
      images: safeImages,
      variants: safeVariants,
      reviews: safeReviews,
      accent_gradient: sanitizeText(body.accent_gradient || 'from-[#FDF3E7] via-[#F6DEBE] to-[#E0B888]', 160),
      is_hidden: Boolean(body.is_hidden),
      featured_on_home: body.featured_on_home !== false,
    };

    const updatedCatalog = saveServerProduct(sanitizedProduct);
    return NextResponse.json({
      success: true,
      data: sanitizedProduct,
      catalog: updatedCatalog,
    });
  } catch (err) {
    return NextResponse.json({ message: 'Error saving product', error: String(err) }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  const denied = requireAdmin(request, 'Delete Product');
  if (denied) return denied;

  try {
    const { searchParams } = new URL(request.url);
    const id = Number(searchParams.get('id'));
    if (!Number.isFinite(id) || id <= 0) {
      return NextResponse.json({ message: 'Valid product id is required' }, { status: 422 });
    }

    const updatedCatalog = deleteServerProduct(id);
    return NextResponse.json({
      success: true,
      catalog: updatedCatalog,
    });
  } catch (err) {
    return NextResponse.json({ message: 'Error deleting product', error: String(err) }, { status: 500 });
  }
}
