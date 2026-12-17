import { NextResponse } from 'next/server';
import {
  getServerCatalog,
  getServerOrders,
  getServerReviews,
  addServerReview,
  deleteServerReview,
  addPendingReview,
  approvePendingReview,
  getPendingReviews,
  rejectPendingReview,
} from '@/lib/serverDb';
import {
  checkRateLimit,
  getClientIp,
  isIpBlocked,
  requireAdmin,
  sanitizeSlug,
  sanitizeText,
  verifyAdminFromRequest,
} from '@/lib/security';
import { sendTelegramOwnerMessage } from '@/lib/sentinel';
import { looksLikeSpam, reviewBodySchema } from '@/lib/schemas';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);

    // Admin-only: moderation queue
    if (searchParams.get('pending') === '1') {
      const denied = requireAdmin(request, 'List Pending Reviews');
      if (denied) return denied;
      return NextResponse.json({ success: true, pending: getPendingReviews() });
    }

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

  const isAdmin = verifyAdminFromRequest(request).authenticated;

  // Rate limit review spam (max 4 reviews per hour per IP) — admins are exempt
  const rl = isAdmin ? { allowed: true, retryAfterSeconds: 0 } : checkRateLimit(`reviews_post_${ip}`, 4, 60 * 60 * 1000);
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
    const orderNumber = sanitizeText(parsed.data.order_number || '', 40).toUpperCase();
    const isVerifiedBuyer = Boolean(
      orderNumber && getServerOrders().some((o) => o.id.toUpperCase() === orderNumber)
    );

    if (!isAdmin && (looksLikeSpam(name) || looksLikeSpam(bodyText))) {
      return NextResponse.json(
        { message: 'Links, emails and phone numbers are not allowed in reviews' },
        { status: 422 }
      );
    }

    const normalized = bodyText.trim().toLowerCase();
    const duplicate = !isAdmin && getServerReviews(slug).some(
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

    // Public reviews are moderated: queued until the owner approves them.
    if (!isAdmin) {
      const pending = addPendingReview(slug, {
        name,
        rating,
        body_ar: bodyText,
        body_en: bodyText,
        product_id: targetProduct.id,
        verified: isVerifiedBuyer,
      });
      void sendTelegramOwnerMessage(
        `📝 تقييم جديد بانتظار موافقتك${isVerifiedBuyer ? ' (✅ مشتري موثّق)' : ''}\nالمنتج: ${targetProduct.name_ar || targetProduct.name_en}\nالتقييم: ${'⭐'.repeat(rating)}\nالاسم: ${name}\n"${bodyText.slice(0, 300)}"\n\nراجعه من الأدمن ← نظرة عامة ← التقييمات المعلقة (#${pending.id}).`
      ).catch(() => {});
      return NextResponse.json({
        success: true,
        pending: true,
        message: 'Thank you! Your review will appear after a quick moderation.',
      });
    }

    const result = addServerReview(slug, {
      name,
      rating,
      body_ar: bodyText,
      body_en: bodyText,
      product_id: targetProduct.id,
      verified: isVerifiedBuyer || isAdmin,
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

export async function PATCH(request: Request) {
  const denied = requireAdmin(request, 'Moderate Product Review');
  if (denied) return denied;

  try {
    const body = await request.json();
    const id = Number(body?.id);
    const action = body?.action;
    if (!Number.isFinite(id) || (action !== 'approve' && action !== 'reject')) {
      return NextResponse.json({ message: 'Valid id and action (approve|reject) are required' }, { status: 422 });
    }

    if (action === 'reject') {
      const ok = rejectPendingReview(id);
      return NextResponse.json({ success: ok }, { status: ok ? 200 : 404 });
    }

    const result = approvePendingReview(id);
    if (!result) return NextResponse.json({ message: 'Pending review not found' }, { status: 404 });
    return NextResponse.json({ success: true, review: result.review, product: result.product });
  } catch {
    return NextResponse.json({ message: 'Error moderating review' }, { status: 500 });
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
