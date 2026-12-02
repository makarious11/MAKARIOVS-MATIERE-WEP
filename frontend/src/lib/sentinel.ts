// ============================================================
// L'VENUS — System Sentinel & Error Reporter (Server Engine)
// Captures Frontend, Backend/API, Database, and Webhook errors,
// scrubs PII, deduplicates recurring incidents, dispatches
// non-blocking notifications (Webhook / Telegram / Email),
// and executes strictly safe, non-destructive self-healing.
// ============================================================

import crypto from 'crypto';
import { NextResponse } from 'next/server';
import { getSqlDb } from '@/lib/sqlDatabase';
import { getClientIp, sanitizeText } from '@/lib/security';

export type SentinelLayer = 'frontend' | 'backend' | 'database' | 'webhook';
export type SentinelSeverity = 'info' | 'warning' | 'error' | 'critical';
export type SentinelIncidentStatus = 'open' | 'healed' | 'resolved';

export interface SentinelIncident {
  fingerprint: string;
  id: string;
  layer: SentinelLayer;
  severity: SentinelSeverity;
  errorType: string;
  route: string;
  message: string;
  probableCause: string;
  probableCauseAr: string;
  occurrences: number;
  firstSeen: string;
  lastSeen: string;
  lastNotifiedAt?: string;
  status: SentinelIncidentStatus;
  contextSummary?: Record<string, string | number | boolean>;
  stackPreview?: string;
}

export interface SentinelHealLog {
  id: string;
  timestamp: string;
  layer: SentinelLayer;
  action: string;
  target: string;
  outcome: 'success' | 'skipped' | 'blocked';
  reason: string;
  safeOnly: boolean;
}

const NOTIFY_COOLDOWN_MS = 10 * 60 * 1000; // 10 minutes between repeated alerts for same fingerprint
const NOTIFY_MILESTONES = new Set([1, 5, 25, 100, 500]);

/**
 * Scrubs emails, Egyptian phone numbers, tokens, and secret fields
 * so zero sensitive personal data is persisted or sent to alerts.
 */
export function scrubSensitiveData(raw: string, maxLen = 400): string {
  if (!raw) return '';
  let clean = String(raw);

  // Mask emails
  clean = clean.replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, '[email]');
  // Mask Egyptian mobile numbers
  clean = clean.replace(/(?:\+?20|0)?1[0125]\d{8}\b/g, '[phone]');
  // Mask Bearer / JWT / hex secrets
  clean = clean.replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [redacted]');
  clean = clean.replace(/\b[a-f0-9]{40,}\b/gi, '[hash]');
  // Mask key=value or "password":"..."
  clean = clean.replace(
    /(password|masterKey|secret|token|cookie|authorization|hmac|apiKey|api_key)\s*[:=]\s*["']?[^"',\s}]+["']?/gi,
    '$1=[redacted]'
  );

  return sanitizeText(clean, maxLen);
}

export function diagnoseProbableCause(
  layer: SentinelLayer,
  errorType: string,
  message: string
): { en: string; ar: string } {
  const hay = `${errorType} ${message}`.toLowerCase();

  if (/ai_.*_failover|http 429|quota|rate.?limit/i.test(hay)) {
    return {
      en: 'AI provider quota/rate-limit reached (HTTP 429); automatic failover switched to the next configured AI provider.',
      ar: 'انتهت الحصة أو حد الطلبات لمزود الذكاء الاصطناعي (HTTP 429)؛ قام النظام تلقائياً بالتحويل إلى المزود البديل.',
    };
  }
  if (/sqlite_busy|database is locked|busy_timeout/i.test(hay)) {
    return {
      en: 'Transient SQLite write contention; WAL busy_timeout or checkpoint recovery applicable.',
      ar: 'تزاحم مؤقت على الكتابة في قاعدة البيانات SQLite؛ يُنصح بمحاولة WAL checkpoint.',
    };
  }
  if (/chunkloaderror|loading chunk|failed to fetch dynamically imported module/i.test(hay)) {
    return {
      en: 'Stale client JS bundle after deployment; safe client cache clear + reload recommended.',
      ar: 'ملف واجهة قديم لدى المتصفح بعد تحديث الموقع؛ تنظيف الكاش المؤقت وإعادة التحميل يحل المشكلة.',
    };
  }
  if (/etimedout|econnrefused|networkerror|failed to fetch|network request failed|abort/i.test(hay)) {
    return {
      en: 'Temporary network drop or upstream service timeout.',
      ar: 'انقطاع مؤقت في الشبكة أو بطء استجابة من مزود خارجي.',
    };
  }
  if (/paymob|hmac|webhook/i.test(hay) || layer === 'webhook') {
    return {
      en: 'Webhook payload mismatch, invalid signature, or external gateway delay.',
      ar: 'تعارض في بيانات الـ Webhook أو التوقيع أو تأخر من بوابة الدفع/الرسائل.',
    };
  }
  if (/401|403|unauthorized|csrf/i.test(hay)) {
    return {
      en: 'Expired session token or blocked CSRF/origin header.',
      ar: 'انتهاء صلاحية الجلسة أو رفض أمني لطلب غير مصرح.',
    };
  }
  if (/syntaxerror|unexpected token|json/i.test(hay)) {
    return {
      en: 'Malformed JSON body or unexpected non-JSON server response.',
      ar: 'استجابة غير متوقعة أو صيغة JSON غير صالحة.',
    };
  }
  if (layer === 'frontend') {
    return {
      en: 'Unhandled client UI exception or async promise rejection.',
      ar: 'خطأ برمجي غير متوقع في واجهة المستخدم أو عملية غير متزامنة.',
    };
  }
  if (layer === 'database') {
    return {
      en: 'Database query or constraint execution failure.',
      ar: 'تعذر تنفيذ استعلام قاعدة البيانات أو قيد الحفظ.',
    };
  }
  return {
    en: 'Unexpected server API exception during request handling.',
    ar: 'استثناء غير متوقع أثناء معالجة الطلب على الخادم.',
  };
}

function buildFingerprint(
  layer: SentinelLayer,
  errorType: string,
  route: string,
  message: string
): string {
  // Normalize volatile numbers/IDs/timestamps so duplicate events group cleanly
  const normalizedMsg = message
    .replace(/\b\d{4,}\b/g, '#N')
    .replace(/\b[a-f0-9-]{8,}\b/gi, '#ID')
    .toLowerCase()
    .slice(0, 180);

  return crypto
    .createHash('sha256')
    .update(`${layer}|${errorType.toLowerCase()}|${route.toLowerCase()}|${normalizedMsg}`)
    .digest('hex')
    .slice(0, 32);
}

export function recordSentinelHealAction(params: {
  layer: SentinelLayer;
  action: string;
  target: string;
  outcome: 'success' | 'skipped' | 'blocked';
  reason: string;
}): SentinelHealLog {
  const entry: SentinelHealLog = {
    id: `heal_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    timestamp: new Date().toISOString(),
    layer: params.layer,
    action: sanitizeText(params.action, 80),
    target: scrubSensitiveData(params.target, 140),
    outcome: params.outcome,
    reason: scrubSensitiveData(params.reason, 240),
    safeOnly: true,
  };

  const db = getSqlDb();
  if (db) {
    try {
      db.prepare(
        'INSERT INTO sentinel_heal_logs (id, timestamp, layer, action, target, outcome, reason, safe_only) VALUES (?, ?, ?, ?, ?, ?, ?, 1)'
      ).run(
        entry.id,
        entry.timestamp,
        entry.layer,
        entry.action,
        entry.target,
        entry.outcome,
        entry.reason
      );
    } catch {}
  }
  return entry;
}

/**
 * Strictly bounded & safe backend recovery:
 * Only runs harmless operations (SQLite WAL checkpoint on lock errors).
 * NEVER alters orders, payments, patrons, or production secrets.
 */
export function attemptSafeBackendRecovery(
  layer: SentinelLayer,
  route: string,
  errorMessage: string
): SentinelHealLog | null {
  const lower = errorMessage.toLowerCase();

  if (layer === 'database' || /sqlite_busy|database is locked/i.test(lower)) {
    const db = getSqlDb();
    if (db) {
      try {
        db.exec('PRAGMA wal_checkpoint(PASSIVE);');
        return recordSentinelHealAction({
          layer: 'database',
          action: 'sqlite_wal_checkpoint',
          target: route,
          outcome: 'success',
          reason: 'Executed safe passive WAL checkpoint after transient database contention.',
        });
      } catch (err: any) {
        return recordSentinelHealAction({
          layer: 'database',
          action: 'sqlite_wal_checkpoint',
          target: route,
          outcome: 'skipped',
          reason: scrubSensitiveData(err?.message || 'Checkpoint skipped', 160),
        });
      }
    }
  }

  return null;
}

export function getTelegramOwnerChatId(): string {
  const envId = process.env.SENTINEL_TELEGRAM_CHAT_ID?.trim();
  if (envId) return envId;

  const db = getSqlDb();
  if (db) {
    try {
      const row = db
        .prepare("SELECT value_json FROM security_kv WHERE key = 'telegram_owner_chat_id'")
        .get();
      if (row?.value_json) {
        const parsed = JSON.parse(row.value_json);
        if (typeof parsed?.chatId === 'string' && parsed.chatId.trim()) {
          return parsed.chatId.trim();
        }
      }
    } catch {}
  }
  return '';
}

export function setTelegramOwnerChatId(chatId: string): void {
  const clean = sanitizeText(chatId, 40).replace(/[^0-9-]/g, '');
  if (!clean) return;
  const db = getSqlDb();
  if (db) {
    db.prepare('INSERT OR REPLACE INTO security_kv (key, value_json, updated_at) VALUES (?, ?, ?)').run(
      'telegram_owner_chat_id',
      JSON.stringify({ chatId: clean }),
      new Date().toISOString()
    );
  }
}

export function getConfiguredNotificationChannels() {
  return {
    webhook: Boolean(process.env.SENTINEL_WEBHOOK_URL?.trim()),
    telegram: Boolean(
      process.env.SENTINEL_TELEGRAM_BOT_TOKEN?.trim() && getTelegramOwnerChatId()
    ),
    telegramBotReady: Boolean(process.env.SENTINEL_TELEGRAM_BOT_TOKEN?.trim()),
    telegramChatLinked: Boolean(getTelegramOwnerChatId()),
    email: Boolean(
      process.env.SENTINEL_EMAIL_WEBHOOK_URL?.trim() ||
        (process.env.RESEND_API_KEY?.trim() && process.env.SENTINEL_ALERT_EMAIL?.trim())
    ),
  };
}

export async function sendTelegramOwnerMessage(text: string): Promise<boolean> {
  const tgToken = process.env.SENTINEL_TELEGRAM_BOT_TOKEN?.trim();
  const tgChat = getTelegramOwnerChatId();
  if (!tgToken || !tgChat || !text.trim()) return false;

  try {
    const res = await fetch(`https://api.telegram.org/bot${tgToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(5000),
      body: JSON.stringify({
        chat_id: tgChat,
        text: text.slice(0, 3900),
        disable_web_page_preview: true,
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function dispatchSentinelNotification(
  incident: SentinelIncident,
  isTest = false
): Promise<{ sentChannels: string[] }> {
  const sentChannels: string[] = [];
  const prefix = isTest ? '🧪 [TEST ALERT]' : `🚨 [${incident.severity.toUpperCase()}]`;
  const summaryLines = [
    `${prefix} L’VENUS System Sentinel`,
    `Layer: ${incident.layer} | Route: ${incident.route}`,
    `Error: ${incident.errorType} (×${incident.occurrences})`,
    `Message: ${incident.message}`,
    `Probable Cause: ${incident.probableCause}`,
    `Time: ${incident.lastSeen}`,
  ];
  const textBody = summaryLines.join('\n');

  const tasks: Promise<void>[] = [];

  // 1. Generic Webhook (Slack / Discord / Custom JSON)
  const webhookUrl = process.env.SENTINEL_WEBHOOK_URL?.trim();
  if (webhookUrl) {
    tasks.push(
      fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(4000),
        body: JSON.stringify({
          text: textBody,
          content: textBody,
          incident: {
            id: incident.id,
            fingerprint: incident.fingerprint,
            layer: incident.layer,
            severity: incident.severity,
            route: incident.route,
            errorType: incident.errorType,
            message: incident.message,
            probableCause: incident.probableCause,
            occurrences: incident.occurrences,
            lastSeen: incident.lastSeen,
          },
        }),
      })
        .then((r) => {
          if (r.ok) sentChannels.push('webhook');
        })
        .catch(() => {})
    );
  }

  // 2. Telegram Bot API
  const tgToken = process.env.SENTINEL_TELEGRAM_BOT_TOKEN?.trim();
  const tgChat = getTelegramOwnerChatId();
  if (tgToken && tgChat) {
    tasks.push(
      fetch(`https://api.telegram.org/bot${tgToken}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(4000),
        body: JSON.stringify({
          chat_id: tgChat,
          text: textBody,
          disable_web_page_preview: true,
        }),
      })
        .then((r) => {
          if (r.ok) sentChannels.push('telegram');
        })
        .catch(() => {})
    );
  }

  // 3. Email via Custom Email Webhook or Resend API
  const emailWebhook = process.env.SENTINEL_EMAIL_WEBHOOK_URL?.trim();
  const resendKey = process.env.RESEND_API_KEY?.trim();
  const alertEmail = process.env.SENTINEL_ALERT_EMAIL?.trim();
  if (emailWebhook) {
    tasks.push(
      fetch(emailWebhook, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(4000),
        body: JSON.stringify({
          to: alertEmail || undefined,
          subject: `${prefix} ${incident.layer}: ${incident.errorType} on ${incident.route}`,
          text: textBody,
        }),
      })
        .then((r) => {
          if (r.ok) sentChannels.push('email');
        })
        .catch(() => {})
    );
  } else if (resendKey && alertEmail) {
    tasks.push(
      fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${resendKey}`,
        },
        signal: AbortSignal.timeout(4000),
        body: JSON.stringify({
          from: process.env.SENTINEL_FROM_EMAIL?.trim() || 'sentinel@lvenus.local',
          to: [alertEmail],
          subject: `${prefix} ${incident.layer}: ${incident.errorType} on ${incident.route}`,
          text: textBody,
        }),
      })
        .then((r) => {
          if (r.ok) sentChannels.push('email');
        })
        .catch(() => {})
    );
  }

  await Promise.allSettled(tasks);
  return { sentChannels };
}

export function reportSentinelIncident(params: {
  layer: SentinelLayer;
  severity?: SentinelSeverity;
  errorType: string;
  route: string;
  message: string;
  stackPreview?: string;
  contextSummary?: Record<string, string | number | boolean>;
  status?: SentinelIncidentStatus;
}): { incident: SentinelIncident; shouldNotify: boolean } {
  const now = new Date().toISOString();
  const cleanType = sanitizeText(params.errorType || 'Error', 80) || 'Error';
  const cleanRoute = scrubSensitiveData(params.route || '/', 160) || '/';
  const cleanMessage = scrubSensitiveData(params.message || 'Unknown error', 360) || 'Unknown error';
  const cleanStack = params.stackPreview ? scrubSensitiveData(params.stackPreview, 420) : undefined;
  const severity: SentinelSeverity = params.severity || 'error';

  const safeCtx: Record<string, string | number | boolean> = {};
  if (params.contextSummary) {
    for (const [k, v] of Object.entries(params.contextSummary).slice(0, 12)) {
      const safeKey = sanitizeText(k, 40);
      if (!safeKey) continue;
      safeCtx[safeKey] =
        typeof v === 'string' ? scrubSensitiveData(v, 120) : typeof v === 'number' || typeof v === 'boolean' ? v : '';
    }
  }

  const fingerprint = buildFingerprint(params.layer, cleanType, cleanRoute, cleanMessage);
  const diagnosis = diagnoseProbableCause(params.layer, cleanType, cleanMessage);

  const db = getSqlDb();
  let incident: SentinelIncident | null = null;
  let shouldNotify = false;

  if (db) {
    try {
      const existingRow = db
        .prepare('SELECT data_json, occurrences, first_seen, last_notified_at FROM sentinel_incidents WHERE fingerprint = ?')
        .get(fingerprint);

      if (existingRow) {
        const prev = JSON.parse(existingRow.data_json) as SentinelIncident;
        const nextCount = (Number(existingRow.occurrences) || 1) + 1;
        const lastNotifMs = existingRow.last_notified_at ? Date.parse(existingRow.last_notified_at) : 0;
        const cooldownElapsed = !lastNotifMs || Date.now() - lastNotifMs >= NOTIFY_COOLDOWN_MS;
        shouldNotify = NOTIFY_MILESTONES.has(nextCount) && cooldownElapsed;

        const nextNotifiedAt = shouldNotify ? now : existingRow.last_notified_at || undefined;
        incident = {
          ...prev,
          severity,
          occurrences: nextCount,
          lastSeen: now,
          lastNotifiedAt: nextNotifiedAt,
          status: params.status || (prev.status === 'resolved' ? 'open' : prev.status),
          contextSummary: Object.keys(safeCtx).length > 0 ? safeCtx : prev.contextSummary,
          stackPreview: cleanStack || prev.stackPreview,
        };

        db.prepare(
          'UPDATE sentinel_incidents SET severity = ?, occurrences = ?, last_seen = ?, last_notified_at = ?, status = ?, data_json = ? WHERE fingerprint = ?'
        ).run(
          incident.severity,
          incident.occurrences,
          incident.lastSeen,
          incident.lastNotifiedAt || null,
          incident.status,
          JSON.stringify(incident),
          fingerprint
        );
      } else {
        shouldNotify = severity === 'error' || severity === 'critical' || severity === 'warning';
        incident = {
          fingerprint,
          id: `snt_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
          layer: params.layer,
          severity,
          errorType: cleanType,
          route: cleanRoute,
          message: cleanMessage,
          probableCause: diagnosis.en,
          probableCauseAr: diagnosis.ar,
          occurrences: 1,
          firstSeen: now,
          lastSeen: now,
          lastNotifiedAt: shouldNotify ? now : undefined,
          status: params.status || 'open',
          contextSummary: Object.keys(safeCtx).length > 0 ? safeCtx : undefined,
          stackPreview: cleanStack,
        };

        db.prepare(
          'INSERT INTO sentinel_incidents (fingerprint, id, layer, severity, error_type, route, message, probable_cause, occurrences, first_seen, last_seen, last_notified_at, status, data_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        ).run(
          incident.fingerprint,
          incident.id,
          incident.layer,
          incident.severity,
          incident.errorType,
          incident.route,
          incident.message,
          incident.probableCause,
          1,
          incident.firstSeen,
          incident.lastSeen,
          incident.lastNotifiedAt || null,
          incident.status,
          JSON.stringify(incident)
        );
      }
    } catch {}
  }

  if (!incident) {
    incident = {
      fingerprint,
      id: `snt_${Date.now()}`,
      layer: params.layer,
      severity,
      errorType: cleanType,
      route: cleanRoute,
      message: cleanMessage,
      probableCause: diagnosis.en,
      probableCauseAr: diagnosis.ar,
      occurrences: 1,
      firstSeen: now,
      lastSeen: now,
      status: params.status || 'open',
      contextSummary: Object.keys(safeCtx).length > 0 ? safeCtx : undefined,
      stackPreview: cleanStack,
    };
  }

  if (shouldNotify) {
    void dispatchSentinelNotification(incident).catch(() => {});
  }

  return { incident, shouldNotify };
}

/**
 * Higher-order wrapper for Next.js App Router API handlers.
 * Catches unexpected exceptions, executes bounded safe recovery,
 * groups & reports incidents asynchronously without leaking traces.
 */
export function withSentinel<TArgs extends any[]>(
  routeLabel: string,
  layer: SentinelLayer,
  handler: (request: Request, ...args: TArgs) => Promise<NextResponse>
) {
  return async (request: Request, ...args: TArgs): Promise<NextResponse> => {
    try {
      const res = await handler(request, ...args);
      if (res.status >= 500) {
        reportSentinelIncident({
          layer,
          severity: 'error',
          errorType: `HTTP_${res.status}`,
          route: routeLabel,
          message: `Server handler returned status ${res.status}`,
          contextSummary: {
            method: request.method,
            status: res.status,
            ipPrefix: getClientIp(request).split('.').slice(0, 2).join('.') + '.*',
          },
        });
      }
      return res;
    } catch (err: any) {
      const errMsg = err?.message || String(err) || 'Unhandled server error';
      const errName = err?.name || 'UnhandledException';
      const isDb = /sqlite|sql|database/i.test(errMsg);
      const effectiveLayer: SentinelLayer = isDb ? 'database' : layer;

      const heal = attemptSafeBackendRecovery(effectiveLayer, routeLabel, errMsg);
      reportSentinelIncident({
        layer: effectiveLayer,
        severity: 'critical',
        errorType: errName,
        route: routeLabel,
        message: errMsg,
        stackPreview: typeof err?.stack === 'string' ? err.stack.split('\n').slice(0, 4).join(' | ') : undefined,
        status: heal?.outcome === 'success' ? 'healed' : 'open',
        contextSummary: {
          method: request.method,
          healedAction: heal?.action || 'none',
        },
      });

      return NextResponse.json(
        {
          message: 'A temporary server issue occurred. Our monitoring system has logged it.',
          message_ar: 'حدث عطل مؤقت في الخادم وتم إبلاغ نظام المراقبة تلقائياً. يرجى المحاولة بعد لحظات.',
        },
        { status: 500 }
      );
    }
  };
}

export function getSentinelOverviewForAdmin() {
  const db = getSqlDb();
  let incidents: SentinelIncident[] = [];
  let healLogs: SentinelHealLog[] = [];

  if (db) {
    try {
      const incRows = db
        .prepare('SELECT data_json FROM sentinel_incidents ORDER BY last_seen DESC LIMIT 120')
        .all();
      incidents = incRows.map((r) => JSON.parse(r.data_json) as SentinelIncident);

      const healRows = db
        .prepare(
          'SELECT id, timestamp, layer, action, target, outcome, reason, safe_only FROM sentinel_heal_logs ORDER BY timestamp DESC LIMIT 100'
        )
        .all();
      healLogs = healRows.map((r) => ({
        id: r.id,
        timestamp: r.timestamp,
        layer: r.layer,
        action: r.action,
        target: r.target,
        outcome: r.outcome,
        reason: r.reason,
        safeOnly: Boolean(r.safe_only),
      }));
    } catch {}
  }

  const openCount = incidents.filter((i) => i.status === 'open').length;
  const healedCount = incidents.filter((i) => i.status === 'healed').length;
  const criticalCount = incidents.filter((i) => i.status === 'open' && i.severity === 'critical').length;
  const totalOccurrences = incidents.reduce((sum, i) => sum + (i.occurrences || 1), 0);

  return {
    summary: {
      totalGroups: incidents.length,
      openCount,
      healedCount,
      criticalCount,
      totalOccurrences,
      healActionsCount: healLogs.length,
    },
    channels: getConfiguredNotificationChannels(),
    incidents,
    healLogs,
  };
}

export function resolveSentinelIncident(fingerprint: string): boolean {
  const db = getSqlDb();
  if (!db) return false;
  const row = db
    .prepare('SELECT data_json FROM sentinel_incidents WHERE fingerprint = ?')
    .get(fingerprint);
  if (!row) return false;
  const inc = JSON.parse(row.data_json) as SentinelIncident;
  const next: SentinelIncident = { ...inc, status: 'resolved' };
  db.prepare('UPDATE sentinel_incidents SET status = ?, data_json = ? WHERE fingerprint = ?').run(
    'resolved',
    JSON.stringify(next),
    fingerprint
  );
  return true;
}

export function clearResolvedSentinelIncidents(): number {
  const db = getSqlDb();
  if (!db) return 0;
  const res = db.prepare("DELETE FROM sentinel_incidents WHERE status = 'resolved'").run();
  return Number(res.changes || 0);
}
