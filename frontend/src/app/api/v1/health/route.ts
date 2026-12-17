import { NextResponse } from 'next/server';
import { getSqlDb } from '@/lib/sqlDatabase';
import { getServerCatalog } from '@/lib/serverDb';

export const dynamic = 'force-dynamic';

export async function GET() {
  const db = getSqlDb();
  let sqliteStatus = 'fallback_json';
  if (db) {
    try {
      const row = db.prepare('PRAGMA journal_mode;').get();
      sqliteStatus = row?.journal_mode ? `connected_${row.journal_mode}` : 'connected';
    } catch {
      sqliteStatus = 'error';
    }
  }

  const productsCount = getServerCatalog().length;

  return NextResponse.json({
    status: 'healthy',
    service: "L'VENUS Maison Full-Stack",
    sqlite: sqliteStatus,
    productsCount,
    nodeVersion: process.version,
    uptimeSeconds: Math.round(process.uptime()),
    timestamp: new Date().toISOString(),
  });
}
