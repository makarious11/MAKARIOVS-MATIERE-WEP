// ============================================================
// L'VENUS — Automatic Background Telegram Poller (Local & Self-Hosted)
// Eliminates manual "Sync" clicks on localhost by polling getUpdates
// safely every 3 seconds in a single HMR-safe Node.js interval.
// Automatically backs off if a production HTTPS webhook is active (409).
// ============================================================

import { generateOwnerOperationsReply } from '@/lib/geminiConcierge';
import { getTelegramOwnerChatId } from '@/lib/sentinel';
import { getSqlDb } from '@/lib/sqlDatabase';

const gTg = globalThis as unknown as {
  __LV_TG_POLLER_TIMER__?: ReturnType<typeof setInterval> | null;
  __LV_TG_POLLING_BUSY__?: boolean;
  __LV_TG_WEBHOOK_CONFLICT__?: boolean;
};

export async function syncTelegramUpdatesOnce(): Promise<{
  ok: boolean;
  repliedCount: number;
  conflict?: boolean;
  error?: string;
}> {
  const botToken = process.env.SENTINEL_TELEGRAM_BOT_TOKEN?.trim();
  const allowedChatId = getTelegramOwnerChatId();
  if (!botToken || !allowedChatId) {
    return { ok: false, repliedCount: 0, error: 'not_linked' };
  }

  if (gTg.__LV_TG_POLLING_BUSY__) {
    return { ok: true, repliedCount: 0 };
  }
  gTg.__LV_TG_POLLING_BUSY__ = true;

  try {
    const db = getSqlDb();
    let lastOffset = 0;
    if (db) {
      try {
        const row = db
          .prepare("SELECT value_json FROM security_kv WHERE key = 'telegram_poll_offset'")
          .get();
        if (row?.value_json) {
          lastOffset = Number(JSON.parse(row.value_json)?.offset || 0);
        }
      } catch {}
    }

    const upRes = await fetch(
      `https://api.telegram.org/bot${botToken}/getUpdates?offset=${lastOffset + 1}&limit=10`,
      { signal: AbortSignal.timeout(8000) }
    );

    if (upRes.status === 409) {
      // Production HTTPS webhook is active — stop local polling cleanly
      gTg.__LV_TG_WEBHOOK_CONFLICT__ = true;
      return { ok: false, repliedCount: 0, conflict: true, error: 'webhook_active' };
    }

    const upJson = await upRes.json().catch(() => null);
    const updates = Array.isArray(upJson?.result) ? upJson.result : [];

    let repliedCount = 0;
    let maxUpdateId = lastOffset;

    for (const u of updates) {
      const uid = Number(u?.update_id || 0);
      if (uid > maxUpdateId) maxUpdateId = uid;
      const msg = u?.message || u?.edited_message;
      const senderChat = msg?.chat?.id !== undefined ? String(msg.chat.id) : '';
      const text = typeof msg?.text === 'string' ? msg.text.trim() : '';
      if (!senderChat || !text || senderChat !== allowedChatId) continue;

      const reply = await generateOwnerOperationsReply(text);
      await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: senderChat,
          text: reply.slice(0, 3900),
          disable_web_page_preview: true,
        }),
      }).catch(() => {});
      repliedCount++;
    }

    if (db && maxUpdateId > lastOffset) {
      db.prepare(
        'INSERT OR REPLACE INTO security_kv (key, value_json, updated_at) VALUES (?, ?, ?)'
      ).run(
        'telegram_poll_offset',
        JSON.stringify({ offset: maxUpdateId }),
        new Date().toISOString()
      );
    }

    return { ok: true, repliedCount };
  } catch (err: any) {
    return { ok: false, repliedCount: 0, error: err?.message || 'poll_failed' };
  } finally {
    gTg.__LV_TG_POLLING_BUSY__ = false;
  }
}

export function ensureTelegramPollerStarted(): void {
  if (typeof window !== 'undefined') return;
  if (process.env.TELEGRAM_DISABLE_POLLING === 'true') return;
  if (gTg.__LV_TG_WEBHOOK_CONFLICT__) return;
  if (gTg.__LV_TG_POLLER_TIMER__) return;

  const botToken = process.env.SENTINEL_TELEGRAM_BOT_TOKEN?.trim();
  if (!botToken) return;

  gTg.__LV_TG_POLLER_TIMER__ = setInterval(() => {
    if (gTg.__LV_TG_WEBHOOK_CONFLICT__) {
      if (gTg.__LV_TG_POLLER_TIMER__) {
        clearInterval(gTg.__LV_TG_POLLER_TIMER__);
        gTg.__LV_TG_POLLER_TIMER__ = null;
      }
      return;
    }
    void syncTelegramUpdatesOnce();
  }, 3000);

  // Don't keep Node event loop alive artificially on shutdown
  if (typeof (gTg.__LV_TG_POLLER_TIMER__ as any)?.unref === 'function') {
    (gTg.__LV_TG_POLLER_TIMER__ as any).unref();
  }
}
