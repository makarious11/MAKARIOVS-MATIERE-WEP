import { NextResponse } from 'next/server';
import {
  checkRateLimit,
  getClientIp,
  isIpBlocked,
} from '@/lib/security';
import {
  recordSentinelHealAction,
  reportSentinelIncident,
  type SentinelLayer,
  type SentinelSeverity,
} from '@/lib/sentinel';

export const dynamic = 'force-dynamic';

const ALLOWED_LAYERS = new Set<SentinelLayer>(['frontend', 'backend', 'database', 'webhook']);
const ALLOWED_SEVERITIES = new Set<SentinelSeverity>(['info', 'warning', 'error', 'critical']);

/**
 * PUBLIC NON-BLOCKING TELEMETRY INGESTION:
 * Receives frontend runtime errors, unhandled rejections, UI crash reports,
 * and safe client self-healing audit logs. Strictly scrubs PII, deduplicates
 * recurring errors, and rate-limits per IP.
 */
export async function POST(request: Request) {
  const ip = getClientIp(request);
  if (isIpBlocked(ip)) {
    return NextResponse.json({ message: 'Forbidden' }, { status: 403 });
  }

  const rl = checkRateLimit(`sentinel_report_${ip}`, 30, 60 * 1000);
  if (!rl.allowed) {
    return NextResponse.json({ ok: false, rateLimited: true }, { status: 429 });
  }

  try {
    const body = await request.json();

    // Optional safe recovery log entry from client (e.g., retry_once or clear_temp_cache)
    if (body?.healAction && typeof body.healAction === 'object') {
      const h = body.healAction;
      const action = String(h.action || '').slice(0, 60);
      // Only allow non-destructive safe action names
      if (['retry_once', 'clear_temp_cache', 'reset_stale_ui_state'].includes(action)) {
        recordSentinelHealAction({
          layer: 'frontend',
          action,
          target: String(h.target || '/'),
          outcome: h.outcome === 'skipped' || h.outcome === 'blocked' ? h.outcome : 'success',
          reason: String(h.reason || 'Safe automated client recovery'),
        });
      }
    }

    if (!body?.message && !body?.errorType) {
      return NextResponse.json({ ok: true });
    }

    const layer: SentinelLayer = ALLOWED_LAYERS.has(body?.layer) ? body.layer : 'frontend';
    const severity: SentinelSeverity = ALLOWED_SEVERITIES.has(body?.severity) ? body.severity : 'error';

    const { incident, shouldNotify } = reportSentinelIncident({
      layer,
      severity,
      errorType: String(body?.errorType || 'ClientError'),
      route: String(body?.route || '/'),
      message: String(body?.message || 'Unknown client runtime error'),
      stackPreview: typeof body?.stackPreview === 'string' ? body.stackPreview : undefined,
      status: body?.healed ? 'healed' : 'open',
      contextSummary:
        body?.context && typeof body.context === 'object'
          ? {
              ...body.context,
              ipPrefix: ip.split('.').slice(0, 2).join('.') + '.*',
            }
          : { ipPrefix: ip.split('.').slice(0, 2).join('.') + '.*' },
    });

    return NextResponse.json({
      ok: true,
      fingerprint: incident.fingerprint,
      occurrences: incident.occurrences,
      notified: shouldNotify,
    });
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }
}
