import crypto from 'crypto';
import { NextResponse } from 'next/server';
import { logSecurityEvent, getClientIp } from '@/lib/security';
import { generateOwnerOperationsReply } from '@/lib/geminiConcierge';
import { getTelegramOwnerChatId, withSentinel } from '@/lib/sentinel';

export const dynamic = 'force-dynamic';

function safeCompare(a: string, b: string): boolean {
  const ha = crypto.createHash('sha256').update(a).digest();
  const hb = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

async function sendTelegramReply(token: string, chatId: string, text: string): Promise<void> {
  // Telegram limit is 4096 chars per message; chunk safely at 3800
  const chunks: string[] = [];
  for (let i = 0; i < text.length; i += 3800) {
    chunks.push(text.slice(i, i + 3800));
  }
  if (chunks.length === 0) return;

  for (const chunk of chunks.slice(0, 3)) {
    await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(8000),
      body: JSON.stringify({
        chat_id: chatId,
        text: chunk,
        disable_web_page_preview: true,
      }),
    }).catch(() => {});
  }
}

/**
 * 2-Way Telegram Owner Bot Webhook:
 * Strictly authenticated by TELEGRAM_WEBHOOK_SECRET (header) + SENTINEL_TELEGRAM_CHAT_ID.
 * Lets the store owner ask natural questions in Arabic/English about live product stock,
 * low-stock alerts, orders, InstaPay/Vodafone Cash revenue, and System Sentinel health.
 */
export const POST = withSentinel('/api/v1/telegram/webhook', 'webhook', async (request: Request) => {
  const ip = getClientIp(request);
  const botToken = process.env.SENTINEL_TELEGRAM_BOT_TOKEN?.trim() || '';
  const allowedChatId = getTelegramOwnerChatId();
  const webhookSecret = process.env.TELEGRAM_WEBHOOK_SECRET?.trim() || '';

  if (!botToken || !allowedChatId) {
    return NextResponse.json(
      { ok: false, message: 'Telegram bot token or chat ID not configured' },
      { status: 503 }
    );
  }

  // Fail-closed in production: the owner bot can change prices/stock, so a Telegram secret token is mandatory.
  if (!webhookSecret && process.env.NODE_ENV === 'production') {
    logSecurityEvent({
      severity: 'critical',
      event: 'TELEGRAM_WEBHOOK_SECRET_MISSING',
      ip,
      path: 'POST /api/v1/telegram/webhook',
      details: 'Rejected webhook call because TELEGRAM_WEBHOOK_SECRET is not configured in production',
    });
    return NextResponse.json(
      { ok: false, message: 'Telegram webhook secret is not configured' },
      { status: 503 }
    );
  }

  if (webhookSecret) {
    const headerSecret = request.headers.get('x-telegram-bot-api-secret-token') || '';
    if (!headerSecret || !safeCompare(headerSecret, webhookSecret)) {
      logSecurityEvent({
        severity: 'critical',
        event: 'TELEGRAM_WEBHOOK_UNAUTHORIZED',
        ip,
        path: 'POST /api/v1/telegram/webhook',
        details: 'Rejected Telegram webhook call with invalid secret header',
      });
      return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
    }
  }

  const update = await request.json().catch(() => null);
  const msg = update?.message || update?.edited_message;
  const chatId = msg?.chat?.id !== undefined ? String(msg.chat.id) : '';
  const text = typeof msg?.text === 'string' ? msg.text.trim() : '';

  if (!chatId || !text) {
    return NextResponse.json({ ok: true });
  }

  // Strictly restrict private store operations data to the owner's authorized Chat ID
  if (chatId !== allowedChatId) {
    logSecurityEvent({
      severity: 'warning',
      event: 'TELEGRAM_UNAUTHORIZED_CHAT',
      ip,
      path: 'POST /api/v1/telegram/webhook',
      details: `Blocked Telegram message from unauthorized chat_id=${chatId}`,
    });
    await sendTelegramReply(
      botToken,
      chatId,
      '⛔ غير مصرح لهذا الحساب بالوصول إلى بيانات إدارة متجر لافينوس.'
    );
    return NextResponse.json({ ok: true });
  }

  const replyText = await generateOwnerOperationsReply(text);
  await sendTelegramReply(botToken, chatId, replyText);

  return NextResponse.json({ ok: true });
});
