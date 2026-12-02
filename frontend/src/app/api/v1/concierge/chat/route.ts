import { NextResponse } from 'next/server';
import { checkRateLimit, getClientIp, isIpBlocked, sanitizeText } from '@/lib/security';
import { generateCustomerConciergeReply, type ConciergeChatTurn } from '@/lib/geminiConcierge';
import { withSentinel } from '@/lib/sentinel';

export const dynamic = 'force-dynamic';

export const POST = withSentinel('/api/v1/concierge/chat', 'backend', async (request: Request) => {
  const ip = getClientIp(request);
  if (isIpBlocked(ip)) {
    return NextResponse.json({ message: 'Access denied' }, { status: 403 });
  }

  // Rate limit: max 25 chat turns per 5 minutes per IP
  const rl = checkRateLimit(`concierge_chat_${ip}`, 25, 5 * 60 * 1000);
  if (!rl.allowed) {
    return NextResponse.json(
      {
        message: 'Too many messages. Please wait a few seconds.',
        message_ar: 'يرجى الانتظار بضع ثوانٍ قبل إرسال رسالة أخرى.',
      },
      { status: 429 }
    );
  }

  const body = await request.json().catch(() => ({}));
  const message = sanitizeText(body?.message || '', 500);
  if (!message) {
    return NextResponse.json({ message: 'Message is required' }, { status: 422 });
  }

  const isArabic = Boolean(body?.isArabic);
  const route = sanitizeText(body?.route || '/', 120) || '/';

  const history: ConciergeChatTurn[] = Array.isArray(body?.history)
    ? body.history
        .slice(-6)
        .filter((h: any) => h && (h.role === 'user' || h.role === 'assistant') && typeof h.text === 'string')
        .map((h: any) => ({
          role: h.role,
          text: sanitizeText(h.text, 400),
        }))
    : [];

  let cartSummary:
    | { itemsCount: number; subtotal: number; items: Array<{ name: string; sizeMl: number; qty: number }> }
    | undefined;
  if (body?.cartSummary && typeof body.cartSummary === 'object') {
    const rawItems = Array.isArray(body.cartSummary.items) ? body.cartSummary.items.slice(0, 6) : [];
    cartSummary = {
      itemsCount: Math.max(0, Number(body.cartSummary.itemsCount) || 0),
      subtotal: Math.max(0, Number(body.cartSummary.subtotal) || 0),
      items: rawItems.map((it: any) => ({
        name: sanitizeText(it?.name || '', 60),
        sizeMl: Math.max(0, Number(it?.sizeMl) || 0),
        qty: Math.max(0, Number(it?.qty) || 0),
      })),
    };
  }

  const result = await generateCustomerConciergeReply({
    message,
    isArabic,
    route,
    history,
    cartSummary,
  });

  return NextResponse.json({
    success: true,
    data: result,
  });
});
