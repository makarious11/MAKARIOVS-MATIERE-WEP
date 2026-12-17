import { NextResponse } from 'next/server';
import { getServerCatalog, getServerReviews, addServerReview, deleteServerReview } from '@/lib/serverDb';
import {
  checkRateLimit,
  getClientIp,
  isIpBlocked,
  requireAdmin,
  sanitizeSlug,
  sanitizeText,
} from '@/lib/security';
import { looksLikeSpam, reviewBodySchema } from '@/lib/schemas';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const slug = sanitizeSlug(searchParams.get('product_slug')) || undefined;
    const reviews = getServerReviews(slug);

    return NextResponse.json({
      success: true,
      reviews,
    });
  } catch (err) {
    void err;
    return NextResponse.json({ message: 'Failed to fetch reviews' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const ip = getClientIp(request);
  if (isIpBlocked(ip)) {
    return NextResponse.json({ message: 'Access denied' }, { status: 403 });
  }

  // Rate limit review spam (max 4 reviews per hour per IP)
  const rl = checkRateLimit(`reviews_post_${ip}`, 4, 60 * 60 * 1000);
  if (!rl.allowed) {
    return NextResponse.json(
      { message: `Too many review submissions. Wait ${rl.retryAfterSeconds}s.` },
      { status: 429 }
    );
  }

  try {
    const raw = await request.json();
    const parsed = reviewBodySchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json({ message: 'Name, rating and review text are required' }, { status: 422 });
    }
    const name = sanitizeText(parsed.data.name, 80);
    const bodyText = sanitizeText(parsed.data.body, 1000);
    const rating = parsed.data.rating;
    const slug = sanitizeSlug(parsed.data.product_slug) || 'la-fleur-du-nil';

    if (looksLikeSpam(name) || looksLikeSpam(bodyText)) {
      return NextResponse.json(
        { message: 'Links, emails and phone numbers are not allowed in reviews' },
        { status: 422 }
      );
    }

    const normalized = bodyText.trim().toLowerCase();
    const duplicate = getServerReviews(slug).some(
      (r) => (r.body_ar || r.body_en || '').trim().toLowerCase() === normalized
    );
    if (duplicate) {
      return NextResponse.json({ message: 'This review was already submitted' }, { status: 409 });
    }

    if (!name || name.length < 2 || !bodyText || bodyText.length < 3) {
      return NextResponse.json({ message: 'Name and review text are required' }, { status: 422 });
    }

    const catalog = getServerCatalog();
    const targetProduct = catalog.find((p) => p.slug === slug && p.is_hidden !== true);
    if (!targetProduct) {
      return NextResponse.json({ message: 'Target product not found' }, { status: 404 });
    }

    const result = addServerReview(slug, {
      name,
      rating,
      body_ar: bodyText,
      body_en: bodyText,
      product_id: targetProduct.id,
    });

    return NextResponse.json({
      success: true,
      review: result.review,
      product: result.product,
      message: 'Review saved permanently to royal archive',
    });
  } catch (err) {
    void err;
    return NextResponse.json({ message: 'Internal server error' }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  const denied = requireAdmin(request, 'Delete Product Review');
  if (denied) return denied;

  try {
    const { searchParams } = new URL(request.url);
    const slug = sanitizeSlug(searchParams.get('product_slug'));
    const reviewId = Number(searchParams.get('id'));

    if (!slug || !Number.isFinite(reviewId) || reviewId <= 0) {
      return NextResponse.json({ message: 'Valid product_slug and review id are required' }, { status: 422 });
    }

    const updatedProduct = deleteServerReview(slug, reviewId);
    return NextResponse.json({
      success: true,
      product: updatedProduct,
      message: 'Review deleted successfully',
    });
  } catch (err) {
    void err;
    return NextResponse.json({ message: 'Error deleting review' }, { status: 500 });
  }
}
