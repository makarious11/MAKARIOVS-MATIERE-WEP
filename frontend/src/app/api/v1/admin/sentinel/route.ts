import { NextResponse } from 'next/server';
import { getSqlDb } from '@/lib/sqlDatabase';
import { logSecurityEvent, requireAdmin, getClientIp, sanitizeText } from '@/lib/security';
import {
  clearResolvedSentinelIncidents,
  dispatchSentinelNotification,
  getSentinelOverviewForAdmin,
  getTelegramOwnerChatId,
  recordSentinelHealAction,
  reportSentinelIncident,
  resolveSentinelIncident,
  setTelegramOwnerChatId,
} from '@/lib/sentinel';
import { generateOwnerOperationsWithAction } from '@/lib/geminiConcierge';
import {
  ensureTelegramPollerStarted,
  syncTelegramUpdatesOnce,
} from '@/lib/telegramPoller';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const denied = requireAdmin(request, 'System Sentinel Monitor');
  if (denied) return denied;

  ensureTelegramPollerStarted();

  return NextResponse.json({
    success: true,
    data: getSentinelOverviewForAdmin(),
  });
}

export async function POST(request: Request) {
  const denied = requireAdmin(request, 'System Sentinel Action');
  if (denied) return denied;

  const ip = getClientIp(request);

  try {
    const body = await request.json();
    const action = String(body?.action || '');

    if (action === 'resolve_incident') {
      const fp = sanitizeText(body?.fingerprint || '', 64);
      if (!fp) {
        return NextResponse.json({ message: 'Missing incident fingerprint' }, { status: 422 });
      }
      const ok = resolveSentinelIncident(fp);
      return NextResponse.json({
        success: ok,
        data: getSentinelOverviewForAdmin(),
      });
    }

    if (action === 'clear_resolved') {
      const removed = clearResolvedSentinelIncidents();
      return NextResponse.json({
        success: true,
        removed,
        data: getSentinelOverviewForAdmin(),
      });
    }

    if (action === 'run_safe_wal_heal') {
      const db = getSqlDb();
      if (db) {
        db.exec('PRAGMA wal_checkpoint(PASSIVE);');
      }
      recordSentinelHealAction({
        layer: 'database',
        action: 'sqlite_wal_checkpoint',
        target: 'lvenus.sqlite',
        outcome: 'success',
        reason: 'Manual safe passive WAL checkpoint triggered by Admin from Sentinel Console.',
      });
      logSecurityEvent({
        severity: 'info',
        event: 'SENTINEL_SAFE_HEAL',
        ip,
        path: 'POST /api/v1/admin/sentinel',
        details: 'Admin ran safe passive SQLite WAL checkpoint',
      });
      return NextResponse.json({
        success: true,
        data: getSentinelOverviewForAdmin(),
      });
    }

    if (action === 'owner_ask') {
      const question = sanitizeText(body?.question || '', 500);
      if (!question) {
        return NextResponse.json({ message: 'Please enter a question' }, { status: 422 });
      }
      const result = await generateOwnerOperationsWithAction(question);
      return NextResponse.json({
        success: true,
        answer: result.answer,
        actionExecuted: result.actionExecuted,
      });
    }

    if (action === 'link_telegram_chat') {
      const botToken = process.env.SENTINEL_TELEGRAM_BOT_TOKEN?.trim();
      if (!botToken) {
        return NextResponse.json({ message: 'SENTINEL_TELEGRAM_BOT_TOKEN is not configured.' }, { status: 422 });
      }

      let chatId = sanitizeText(body?.chatId || '', 40).replace(/[^0-9-]/g, '');
      if (!chatId) {
        const upRes = await fetch(`https://api.telegram.org/bot${botToken}/getUpdates?limit=15`, {
          signal: AbortSignal.timeout(8000),
        });
        const upJson = await upRes.json().catch(() => null);
        const results = Array.isArray(upJson?.result) ? upJson.result : [];
        const lastWithChat = [...results].reverse().find((u: any) => u?.message?.chat?.id !== undefined);
        if (lastWithChat) {
          chatId = String(lastWithChat.message.chat.id);
        }
      }
      if (!chatId) {
        chatId = getTelegramOwnerChatId();
      }

      if (!chatId) {
        return NextResponse.json(
          {
            message: 'No Telegram chat found yet. Open your bot in Telegram and send /start first, then click again.',
            message_ar: 'لم يتم العثور على محادثة بعد. افتح البوت على تليجرام وأرسل له /start ثم اضغط الزر مرة أخرى.',
          },
          { status: 404 }
        );
      }

      setTelegramOwnerChatId(chatId);

      // On public HTTPS (Vercel), automatically register Telegram Webhook so the bot replies 24/7
      let webhookUrl = '';
      let webhookRegistered = false;
      try {
        const reqUrl = new URL(request.url);
        const isLocalHost =
          reqUrl.hostname === 'localhost' ||
          reqUrl.hostname === '127.0.0.1' ||
          reqUrl.hostname.endsWith('.local');
        if (reqUrl.protocol === 'https:' && !isLocalHost) {
          webhookUrl = `${reqUrl.origin}/api/v1/telegram/webhook`;
          const webhookSecret = process.env.TELEGRAM_WEBHOOK_SECRET?.trim();
          const whRes = await fetch(`https://api.telegram.org/bot${botToken}/setWebhook`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: AbortSignal.timeout(8000),
            body: JSON.stringify({
              url: webhookUrl,
              ...(webhookSecret ? { secret_token: webhookSecret } : {}),
            }),
          });
          const whJson = await whRes.json().catch(() => null);
          webhookRegistered = Boolean(whRes.ok && whJson?.ok);
        } else {
          ensureTelegramPollerStarted();
        }
      } catch {
        ensureTelegramPollerStarted();
      }

      await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: chatId,
          text: webhookRegistered
            ? '✅ تم ربط بوت لوفينوس الذكي وتفعيل Webhook السحابي بنجاح! سأرد عليك تلقائياً 24/7.'
            : '✅ تم ربط بوت لوفينوس الذكي (L’VENUS Sentinel & AI Ops) بحسابك بنجاح! يمكنك الآن سؤالي عن المخزون أو الطلبات أو استلام تنبيهات الأعطال فوراً.',
        }),
      }).catch(() => {});

      return NextResponse.json({
        success: true,
        chatId,
        webhookRegistered,
        webhookUrl,
        data: getSentinelOverviewForAdmin(),
      });
    }

    if (action === 'sync_telegram_updates') {
      ensureTelegramPollerStarted();
      const syncRes = await syncTelegramUpdatesOnce();
      if (!syncRes.ok && syncRes.error === 'not_linked') {
        return NextResponse.json(
          {
            message: 'Link your Telegram chat first (send /start to the bot and click Auto-Link).',
            message_ar: 'يرجى ربط حساب التلجرام أولاً عبر إرسال /start للبوت ثم الضغط على زر الربط.',
          },
          { status: 422 }
        );
      }

      return NextResponse.json({
        success: syncRes.ok,
        repliedCount: syncRes.repliedCount,
        data: getSentinelOverviewForAdmin(),
      });
    }

    if (action === 'test_notification') {
      const { incident } = reportSentinelIncident({
        layer: 'backend',
        severity: 'info',
        errorType: 'SENTINEL_SELF_TEST',
        route: '/api/v1/admin/sentinel',
        message: 'Diagnostic test alert triggered from Admin Sentinel Console.',
        status: 'resolved',
      });
      const result = await dispatchSentinelNotification(incident, true);
      return NextResponse.json({
        success: true,
        sentChannels: result.sentChannels,
        data: getSentinelOverviewForAdmin(),
      });
    }

    return NextResponse.json({ message: 'Unknown Sentinel action' }, { status: 400 });
  } catch (err: any) {
    return NextResponse.json(
      { message: 'Sentinel action failed', error: err?.message || String(err) },
      { status: 500 }
    );
  }
}
