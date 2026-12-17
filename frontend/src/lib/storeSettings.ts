import { getSqlDb } from '@/lib/sqlDatabase';
import { FREE_SHIPPING_THRESHOLD_EGP } from '@/lib/constants';

export interface StorefrontSettings {
  /** Minimum order subtotal (EGP) to unlock free shipping. Set 0 to disable free shipping. */
  freeShippingThresholdEgp: number;
  /** 'auto' = smart default, 'none' = hide upsell box in MiniCart, or a specific product slug */
  upsellProductSlug: string;
  updatedAt?: string;
}

const SETTINGS_KEY = 'store_settings';

export const DEFAULT_STORE_SETTINGS: StorefrontSettings = {
  freeShippingThresholdEgp: FREE_SHIPPING_THRESHOLD_EGP,
  upsellProductSlug: 'auto',
};

export function getStoreSettings(): StorefrontSettings {
  const db = getSqlDb();
  if (!db) return { ...DEFAULT_STORE_SETTINGS };
  try {
    const row = db.prepare('SELECT value_json FROM security_kv WHERE key = ?').get(SETTINGS_KEY);
    if (!row?.value_json) return { ...DEFAULT_STORE_SETTINGS };
    const parsed = JSON.parse(row.value_json) as Partial<StorefrontSettings>;
    const threshold = Number(parsed.freeShippingThresholdEgp);
    return {
      freeShippingThresholdEgp:
        Number.isFinite(threshold) && threshold >= 0 ? Math.round(threshold) : FREE_SHIPPING_THRESHOLD_EGP,
      upsellProductSlug:
        typeof parsed.upsellProductSlug === 'string' && parsed.upsellProductSlug.trim()
          ? parsed.upsellProductSlug.trim()
          : 'auto',
      updatedAt: parsed.updatedAt,
    };
  } catch {
    return { ...DEFAULT_STORE_SETTINGS };
  }
}

export function saveStoreSettings(input: Partial<StorefrontSettings>): StorefrontSettings {
  const current = getStoreSettings();
  const rawThreshold =
    input.freeShippingThresholdEgp !== undefined
      ? Number(input.freeShippingThresholdEgp)
      : current.freeShippingThresholdEgp;

  const next: StorefrontSettings = {
    freeShippingThresholdEgp:
      Number.isFinite(rawThreshold) && rawThreshold >= 0
        ? Math.min(100_000, Math.round(rawThreshold))
        : current.freeShippingThresholdEgp,
    upsellProductSlug:
      typeof input.upsellProductSlug === 'string' && input.upsellProductSlug.trim()
        ? input.upsellProductSlug.trim().slice(0, 120)
        : current.upsellProductSlug,
    updatedAt: new Date().toISOString(),
  };

  const db = getSqlDb();
  if (db) {
    db.prepare('INSERT OR REPLACE INTO security_kv (key, value_json, updated_at) VALUES (?, ?, ?)').run(
      SETTINGS_KEY,
      JSON.stringify(next),
      next.updatedAt || new Date().toISOString()
    );
  }
  return next;
}
