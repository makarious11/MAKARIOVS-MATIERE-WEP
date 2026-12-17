import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getSqlDb } from '@/lib/sqlDatabase';
import {
  checkRateLimit,
  getClientIp,
  isIpBlocked,
  requireAdmin,
  sanitizeSlug,
  sanitizeText,
} from '@/lib/security';
import { sendTelegramOwnerMessage } from '@/lib/sentinel';

export const dynamic = 'force-dynamic';

const WAITLIST_KEY = 'waitlist_entries';
const MAX_WAITLIST = 500;

interface WaitlistEntry {
  code: string;
  product_slug: string;
  product_name: string;
  variant_size: number;
  client_name: string;
  client_contact: string;
  created_at: string;
}

const waitlistSchema = z.object({
  product_slug: z.string().trim().min(1).max(120),
  product_name: z.string().trim().min(1).max(160),
  variant_size: z.coerce.number().min(0).max(10000).default(0),
  client_name: z.string().trim().min(2).max(100),
  client_contact: z.string().trim().min(5).max(140),
});

function readWaitlist(): WaitlistEntry[] {
  const db = getSqlDb();
  if (!db) return [];
  try {
    const row = db.prepare('SELECT value_json FROM security_kv WHERE key = ?').get(WAITLIST_KEY);
    const parsed = row?.value_json ? JSON.parse(row.value_json) : [];
    return Array.isArray(parsed) ? (parsed as WaitlistEntry[]) : [];
  } catch {
    return [];
  }
}

function writeWaitlist(entries: WaitlistEntry[]): void {
  const db = getSqlDb();
  if (!db) return;
  db.prepare('INSERT OR REPLACE INTO security_kv (key, value_json, updated_at) VALUES (?, ?, ?)').run(
    WAITLIST_KEY,
    JSON.stringify(entries.slice(0, MAX_WAITLIST)),
    new Date().toISOString()
  );
}

export async function GET(request: Request) {
  const denied = requireAdmin(request, 'List Waitlist Entries');
  if (denied) return denied;
  return NextResponse.json({ success: true, entries: readWaitlist() });
}

export async function POST(request: Request) {
  const ip = getClientIp(request);
  if (isIpBlocked(ip)) {
    return NextResponse.json({ message: 'Access denied' }, { status: 403 });
  }

  const rl = checkRateLimit(`waitlist_${ip}`, 10, 60 * 60 * 1000);
  if (!rl.allowed) {
    return NextResponse.json(
      { message: `Too many requests. Please wait ${rl.retryAfterSeconds}s.` },
      { status: 429 }
    );
  }

  try {
    const body = await request.json();
    const parsed = waitlistSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ message: 'Valid name, contact, and product are required' }, { status: 422 });
    }

    const code = `LV-VIP-${Math.floor(100000 + Math.random() * 900000)}`;
    const entry: WaitlistEntry = {
      code,
      product_slug: sanitizeSlug(parsed.data.product_slug) || 'product',
      product_name: sanitizeText(parsed.data.product_name, 160),
      variant_size: parsed.data.variant_size,
      client_name: sanitizeText(parsed.data.client_name, 100),
      client_contact: sanitizeText(parsed.data.client_contact, 140),
      created_at: new Date().toISOString(),
    };

    const current = readWaitlist();
    writeWaitlist([entry, ...current]);

    void sendTelegramOwnerMessage(
      `🔔 حجز جديد في قائمة الانتظار (Back-in-Stock)\n` +
        `• المنتج: ${entry.product_name}${entry.variant_size ? ` (${entry.variant_size}ml)` : ''}\n` +
        `• العميل: ${entry.client_name}\n` +
        `• التواصل: ${entry.client_contact}\n` +
        `• كود الحجز: ${entry.code}`
    ).catch(() => {});

    return NextResponse.json({ success: true, code, entry });
  } catch {
    return NextResponse.json({ message: 'Unable to save waitlist reservation' }, { status: 500 });
  }
}
