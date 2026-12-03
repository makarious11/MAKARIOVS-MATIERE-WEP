import { NextResponse } from 'next/server';
import { getSqlDb } from '@/lib/sqlDatabase';
import { getClientIp, logSecurityEvent, requireAdmin } from '@/lib/security';

export const dynamic = 'force-dynamic';

const KV_KEY = 'site_christmas_theme';

function readChristmasThemeState(): boolean {
  const db = getSqlDb();
  if (!db) return false;
  try {
    const row = db.prepare('SELECT value_json FROM security_kv WHERE key = ?').get(KV_KEY);
    if (row?.value_json) {
      return Boolean(JSON.parse(row.value_json)?.enabled);
    }
  } catch {}
  return false;
}

export async function GET() {
  return NextResponse.json({
    success: true,
    christmasTheme: readChristmasThemeState(),
  });
}

export async function POST(request: Request) {
  const denied = requireAdmin(request, 'Toggle Site Christmas Theme');
  if (denied) return denied;

  const ip = getClientIp(request);
  try {
    const body = await request.json().catch(() => ({}));
    const current = readChristmasThemeState();
    const nextEnabled = typeof body?.enabled === 'boolean' ? body.enabled : !current;

    const db = getSqlDb();
    if (db) {
      db.prepare('INSERT OR REPLACE INTO security_kv (key, value_json, updated_at) VALUES (?, ?, ?)').run(
        KV_KEY,
        JSON.stringify({ enabled: nextEnabled }),
        new Date().toISOString()
      );
    }

    logSecurityEvent({
      severity: 'info',
      event: 'SITE_THEME_TOGGLED',
      ip,
      path: 'POST /api/v1/site-theme',
      details: `Christmas theme set to ${nextEnabled ? 'ENABLED' : 'DISABLED'}`,
    });

    return NextResponse.json({
      success: true,
      christmasTheme: nextEnabled,
    });
  } catch (err: any) {
    return NextResponse.json(
      { message: 'Failed to update site theme', error: err?.message || String(err) },
      { status: 500 }
    );
  }
}
