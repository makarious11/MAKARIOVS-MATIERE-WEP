import { NextResponse } from 'next/server';
import { getSqlDb } from '@/lib/sqlDatabase';
import { getClientIp, logSecurityEvent, requireAdmin } from '@/lib/security';

export const dynamic = 'force-dynamic';

const KV_KEY = 'site_christmas_theme';
const COOKIE_NAME = 'lv_christmas_theme';

const gTheme = globalThis as unknown as {
  __LV_CHRISTMAS_THEME__?: boolean;
};

function readChristmasThemeState(request?: Request): { enabled: boolean; source: string } {
  // 1. Env override (guaranteed across all Vercel serverless instances)
  if (process.env.NEXT_PUBLIC_CHRISTMAS_THEME === 'true') {
    return { enabled: true, source: 'env' };
  }

  // 2. Persistent SQLite (local / VPS / persistent volume)
  const db = getSqlDb();
  if (db) {
    try {
      const row = db.prepare('SELECT value_json FROM security_kv WHERE key = ?').get(KV_KEY);
      if (row?.value_json) {
        const val = Boolean(JSON.parse(row.value_json)?.enabled);
        gTheme.__LV_CHRISTMAS_THEME__ = val;
        return { enabled: val, source: 'sqlite' };
      }
    } catch {}
  }

  // 3. In-memory container fallback
  if (typeof gTheme.__LV_CHRISTMAS_THEME__ === 'boolean') {
    return { enabled: gTheme.__LV_CHRISTMAS_THEME__, source: 'memory' };
  }

  // 4. Request cookie fallback (ensures Admin/tester sees their toggle across Vercel cold containers)
  if (request) {
    const cookieHeader = request.headers.get('cookie') || '';
    const match = cookieHeader.match(/(?:^|;\s*)lv_christmas_theme=(1|0|true|false)/i);
    if (match?.[1]) {
      return { enabled: match[1] === '1' || match[1].toLowerCase() === 'true', source: 'cookie' };
    }
  }

  return { enabled: false, source: 'default' };
}

export async function GET(request: Request) {
  const state = readChristmasThemeState(request);
  return NextResponse.json({
    success: true,
    christmasTheme: state.enabled,
    source: state.source,
    isVercelEphemeral: Boolean(process.env.VERCEL),
  });
}

export async function POST(request: Request) {
  const denied = requireAdmin(request, 'Toggle Site Christmas Theme');
  if (denied) return denied;

  const ip = getClientIp(request);
  try {
    const body = await request.json().catch(() => ({}));
    const current = readChristmasThemeState(request).enabled;
    const nextEnabled = typeof body?.enabled === 'boolean' ? body.enabled : !current;

    gTheme.__LV_CHRISTMAS_THEME__ = nextEnabled;
    let persistedTo: 'sqlite' | 'memory' = 'memory';

    const db = getSqlDb();
    if (db) {
      try {
        db.prepare('INSERT OR REPLACE INTO security_kv (key, value_json, updated_at) VALUES (?, ?, ?)').run(
          KV_KEY,
          JSON.stringify({ enabled: nextEnabled }),
          new Date().toISOString()
        );
        persistedTo = process.env.VERCEL ? 'memory' : 'sqlite';
      } catch {}
    }

    logSecurityEvent({
      severity: 'info',
      event: 'SITE_THEME_TOGGLED',
      ip,
      path: 'POST /api/v1/site-theme',
      details: `Christmas theme set to ${nextEnabled ? 'ENABLED' : 'DISABLED'} (${persistedTo})`,
    });

    const response = NextResponse.json({
      success: true,
      christmasTheme: nextEnabled,
      persistedTo,
      isVercelEphemeral: Boolean(process.env.VERCEL),
    });

    response.cookies.set(COOKIE_NAME, nextEnabled ? '1' : '0', {
      path: '/',
      maxAge: 60 * 60 * 24 * 60,
      sameSite: 'lax',
    });

    return response;
  } catch (err: any) {
    return NextResponse.json(
      { message: 'Failed to update site theme', error: err?.message || String(err) },
      { status: 500 }
    );
  }
}
