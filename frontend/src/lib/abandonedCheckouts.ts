import { getSqlDb } from '@/lib/sqlDatabase';
import { normalizePhone } from '@/lib/patronAuth';

export interface AbandonedCheckoutEntry {
  phone: string;
  name: string;
  governorate: string;
  subtotal: number;
  itemsSummary: string;
  updatedAt: string;
  recovered?: boolean;
  recoveredOrderId?: string;
}

const KV_KEY = 'abandoned_checkouts_v1';

export function readAbandonedCheckouts(): AbandonedCheckoutEntry[] {
  const db = getSqlDb();
  if (!db) return [];
  try {
    const row = db.prepare('SELECT value_json FROM security_kv WHERE key = ?').get(KV_KEY);
    if (row?.value_json) {
      const parsed = JSON.parse(row.value_json);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {}
  return [];
}

export function writeAbandonedCheckouts(list: AbandonedCheckoutEntry[]): void {
  const db = getSqlDb();
  if (!db) return;
  try {
    db.prepare('INSERT OR REPLACE INTO security_kv (key, value_json, updated_at) VALUES (?, ?, ?)').run(
      KV_KEY,
      JSON.stringify(list.slice(0, 150)),
      new Date().toISOString()
    );
  } catch {}
}

export function markAbandonedCheckoutRecovered(rawPhone: string, orderId: string): void {
  const norm = normalizePhone(rawPhone);
  if (!norm) return;
  const list = readAbandonedCheckouts();
  let changed = false;
  const updated = list.map((entry) => {
    if (normalizePhone(entry.phone) === norm && !entry.recovered) {
      changed = true;
      return { ...entry, recovered: true, recoveredOrderId: orderId, updatedAt: new Date().toISOString() };
    }
    return entry;
  });
  if (changed) writeAbandonedCheckouts(updated);
}
