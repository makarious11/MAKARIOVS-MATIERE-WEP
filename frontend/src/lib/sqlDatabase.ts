// ============================================================
// L'VENUS — Relational ACID Database Engine (SQLite WAL Mode)
// Built on Node.js native `node:sqlite` (zero native build deps),
// featuring WAL concurrency, foreign/unique constraints, indexed lookups,
// atomic BEGIN IMMEDIATE transactions, & zero-loss JSON auto-migration.
// ============================================================

import fs from 'fs';
import path from 'path';

export interface SqliteStatementLike {
  run: (...params: any[]) => { changes: number | bigint; lastInsertRowid: number | bigint };
  get: (...params: any[]) => any;
  all: (...params: any[]) => any[];
}

export interface SqliteDatabaseLike {
  exec: (sql: string) => void;
  prepare: (sql: string) => SqliteStatementLike;
  close: () => void;
}

export function resolveDataDir(): string {
  if (fs.existsSync(path.join(process.cwd(), 'src'))) {
    const d = path.join(process.cwd(), 'data');
    if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true });
    return d;
  }
  const dInFrontend = path.join(process.cwd(), 'frontend', 'data');
  if (fs.existsSync(path.join(process.cwd(), 'frontend'))) {
    if (!fs.existsSync(dInFrontend)) fs.mkdirSync(dInFrontend, { recursive: true });
    return dInFrontend;
  }
  const rootD = path.join(process.cwd(), 'data');
  if (!fs.existsSync(rootD)) fs.mkdirSync(rootD, { recursive: true });
  return rootD;
}

const g = globalThis as unknown as {
  __LV_SQLITE_DB__?: SqliteDatabaseLike | null;
  __LV_SQLITE_INIT_DONE__?: boolean;
};

function loadBuiltinSqlite(): { DatabaseSync: new (path: string) => SqliteDatabaseLike } | null {
  try {
    const getBuiltin = (process as unknown as { getBuiltinModule?: (id: string) => any }).getBuiltinModule;
    if (typeof getBuiltin === 'function') {
      const mod = getBuiltin('node:sqlite');
      if (mod?.DatabaseSync) return mod;
    }
  } catch {}
  return null;
}

function readLegacyJsonIfExists<T>(filePath: string): T | null {
  try {
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    return parsed ?? null;
  } catch {
    return null;
  }
}

function initSchema(db: SqliteDatabaseLike): void {
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA temp_store = MEMORY;
    PRAGMA cache_size = -16000;
    PRAGMA mmap_size = 67108864;
    PRAGMA busy_timeout = 5000;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS db_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS categories (
      slug TEXT PRIMARY KEY,
      id TEXT NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 1,
      is_active INTEGER NOT NULL DEFAULT 1,
      data_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_categories_sort ON categories(sort_order);

    CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY,
      slug TEXT UNIQUE NOT NULL,
      category_slug TEXT NOT NULL DEFAULT 'parfums',
      is_hidden INTEGER NOT NULL DEFAULT 0,
      featured_on_home INTEGER NOT NULL DEFAULT 1,
      data_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_products_slug ON products(slug);
    CREATE INDEX IF NOT EXISTS idx_products_cat ON products(category_slug);

    CREATE TABLE IF NOT EXISTS reviews (
      id INTEGER PRIMARY KEY,
      product_slug TEXT NOT NULL,
      rating INTEGER NOT NULL DEFAULT 5,
      created_at TEXT NOT NULL,
      data_json TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_reviews_slug ON reviews(product_slug);

    CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY,
      phone TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'Processing',
      payment_method TEXT NOT NULL DEFAULT 'COD',
      payment_status TEXT NOT NULL DEFAULT 'pending',
      payment_ref TEXT,
      total REAL NOT NULL DEFAULT 0,
      order_date TEXT NOT NULL DEFAULT '',
      created_seq INTEGER NOT NULL,
      data_json TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_orders_phone ON orders(phone);
    CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);
    CREATE INDEX IF NOT EXISTS idx_orders_seq ON orders(created_seq DESC);

    CREATE TABLE IF NOT EXISTS patrons (
      id TEXT PRIMARY KEY,
      norm_phone TEXT NOT NULL DEFAULT '',
      email_lower TEXT NOT NULL DEFAULT '',
      data_json TEXT NOT NULL,
      updated_seq INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_patrons_phone ON patrons(norm_phone);
    CREATE INDEX IF NOT EXISTS idx_patrons_email ON patrons(email_lower);

    CREATE TABLE IF NOT EXISTS coupons (
      id INTEGER PRIMARY KEY,
      code TEXT UNIQUE NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      used_count INTEGER NOT NULL DEFAULT 0,
      data_json TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_coupons_code ON coupons(code);

    CREATE TABLE IF NOT EXISTS contacts (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL,
      created_at TEXT NOT NULL,
      data_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS newsletter (
      email TEXT PRIMARY KEY,
      ip TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS payment_claims (
      order_number TEXT PRIMARY KEY,
      method TEXT NOT NULL,
      expected_amount REAL NOT NULL,
      screenshot_hash TEXT,
      reference_id TEXT NOT NULL DEFAULT '',
      sender_phone TEXT NOT NULL DEFAULT '',
      verification_status TEXT NOT NULL,
      stock_deducted INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      data_json TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_claims_hash ON payment_claims(screenshot_hash);
    CREATE INDEX IF NOT EXISTS idx_claims_ref ON payment_claims(reference_id);
    CREATE INDEX IF NOT EXISTS idx_claims_status ON payment_claims(verification_status);

    CREATE TABLE IF NOT EXISTS payment_sms_ledger (
      id TEXT PRIMARY KEY,
      sms_hash TEXT UNIQUE NOT NULL,
      channel TEXT NOT NULL,
      amount REAL NOT NULL,
      sender_phone TEXT NOT NULL DEFAULT '',
      reference_id TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL,
      matched_order_number TEXT,
      received_at TEXT NOT NULL,
      data_json TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_sms_status ON payment_sms_ledger(status);
    CREATE INDEX IF NOT EXISTS idx_sms_ref ON payment_sms_ledger(reference_id);

    CREATE TABLE IF NOT EXISTS payment_audit (
      seq INTEGER PRIMARY KEY,
      id TEXT UNIQUE NOT NULL,
      timestamp TEXT NOT NULL,
      event TEXT NOT NULL,
      order_number TEXT NOT NULL,
      method TEXT NOT NULL,
      amount REAL NOT NULL,
      actor TEXT NOT NULL,
      ip TEXT NOT NULL,
      details TEXT NOT NULL,
      prev_hash TEXT NOT NULL,
      entry_hash TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS payment_idempotency (
      idem_key TEXT PRIMARY KEY,
      order_number TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS security_kv (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sentinel_incidents (
      fingerprint TEXT PRIMARY KEY,
      id TEXT NOT NULL,
      layer TEXT NOT NULL,
      severity TEXT NOT NULL,
      error_type TEXT NOT NULL,
      route TEXT NOT NULL,
      message TEXT NOT NULL,
      probable_cause TEXT NOT NULL,
      occurrences INTEGER NOT NULL DEFAULT 1,
      first_seen TEXT NOT NULL,
      last_seen TEXT NOT NULL,
      last_notified_at TEXT,
      status TEXT NOT NULL DEFAULT 'open',
      data_json TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_sentinel_status ON sentinel_incidents(status, last_seen DESC);
    CREATE INDEX IF NOT EXISTS idx_sentinel_layer ON sentinel_incidents(layer, last_seen DESC);

    CREATE TABLE IF NOT EXISTS sentinel_heal_logs (
      id TEXT PRIMARY KEY,
      timestamp TEXT NOT NULL,
      layer TEXT NOT NULL,
      action TEXT NOT NULL,
      target TEXT NOT NULL,
      outcome TEXT NOT NULL,
      reason TEXT NOT NULL,
      safe_only INTEGER NOT NULL DEFAULT 1
    );
    CREATE INDEX IF NOT EXISTS idx_heal_ts ON sentinel_heal_logs(timestamp DESC);
  `);
}

function isMigrated(db: SqliteDatabaseLike, key: string): boolean {
  const row = db.prepare('SELECT value FROM db_meta WHERE key = ?').get(key);
  return Boolean(row?.value === '1');
}

function markMigrated(db: SqliteDatabaseLike, key: string): void {
  db.prepare('INSERT OR REPLACE INTO db_meta (key, value) VALUES (?, ?)').run(key, '1');
}

function migrateLegacyJsonFiles(db: SqliteDatabaseLike, dataDir: string): void {
  const now = new Date().toISOString();

  // 1. Categories
  if (!isMigrated(db, 'migrated_categories_v1')) {
    const legacy = readLegacyJsonIfExists<any[]>(path.join(dataDir, 'categories.json'));
    if (Array.isArray(legacy) && legacy.length > 0) {
      db.exec('BEGIN IMMEDIATE');
      try {
        const stmt = db.prepare(
          'INSERT OR REPLACE INTO categories (slug, id, sort_order, is_active, data_json, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
        );
        for (const c of legacy) {
          if (!c?.slug) continue;
          stmt.run(
            String(c.slug),
            String(c.id || `cat-${c.slug}`),
            Number(c.sort_order) || 1,
            c.is_active !== false ? 1 : 0,
            JSON.stringify(c),
            now
          );
        }
        markMigrated(db, 'migrated_categories_v1');
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    }
  }

  // 2. Catalog products
  if (!isMigrated(db, 'migrated_catalog_v1')) {
    const legacy = readLegacyJsonIfExists<any[]>(path.join(dataDir, 'catalog.json'));
    if (Array.isArray(legacy) && legacy.length > 0) {
      db.exec('BEGIN IMMEDIATE');
      try {
        const stmt = db.prepare(
          'INSERT OR REPLACE INTO products (id, slug, category_slug, is_hidden, featured_on_home, data_json, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
        );
        for (const p of legacy) {
          if (!p?.id || !p?.slug) continue;
          stmt.run(
            Number(p.id),
            String(p.slug),
            String(p.category_slug || 'parfums'),
            p.is_hidden === true ? 1 : 0,
            p.featured_on_home !== false ? 1 : 0,
            JSON.stringify(p),
            now
          );
        }
        markMigrated(db, 'migrated_catalog_v1');
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    }
  }

  // 3. Reviews
  if (!isMigrated(db, 'migrated_reviews_v1')) {
    const legacy = readLegacyJsonIfExists<any[]>(path.join(dataDir, 'reviews.json'));
    if (Array.isArray(legacy) && legacy.length > 0) {
      db.exec('BEGIN IMMEDIATE');
      try {
        const stmt = db.prepare(
          'INSERT OR REPLACE INTO reviews (id, product_slug, rating, created_at, data_json) VALUES (?, ?, ?, ?, ?)'
        );
        for (const r of legacy) {
          if (!r?.id || !r?.product_slug) continue;
          stmt.run(Number(r.id), String(r.product_slug), Number(r.rating) || 5, String(r.date || now), JSON.stringify(r));
        }
        markMigrated(db, 'migrated_reviews_v1');
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    }
  }

  // 4. Orders
  if (!isMigrated(db, 'migrated_orders_v1')) {
    const legacy = readLegacyJsonIfExists<any[]>(path.join(dataDir, 'orders.json'));
    if (Array.isArray(legacy) && legacy.length > 0) {
      db.exec('BEGIN IMMEDIATE');
      try {
        const stmt = db.prepare(
          'INSERT OR REPLACE INTO orders (id, phone, status, payment_method, payment_status, payment_ref, total, order_date, created_seq, data_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        );
        const baseSeq = Date.now();
        legacy.forEach((o, idx) => {
          if (!o?.id) return;
          stmt.run(
            String(o.id),
            String(o.phone || ''),
            String(o.status || 'Processing'),
            String(o.payment || 'COD'),
            String(o.paymentStatus || 'pending'),
            o.paymentRef ? String(o.paymentRef) : null,
            Number(o.total) || 0,
            String(o.date || ''),
            baseSeq - idx,
            JSON.stringify(o)
          );
        });
        markMigrated(db, 'migrated_orders_v1');
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    }
  }

  // 5. Patrons
  if (!isMigrated(db, 'migrated_patrons_v1')) {
    const legacy = readLegacyJsonIfExists<any[]>(path.join(dataDir, 'patrons.json'));
    if (Array.isArray(legacy) && legacy.length > 0) {
      db.exec('BEGIN IMMEDIATE');
      try {
        const stmt = db.prepare(
          'INSERT OR REPLACE INTO patrons (id, norm_phone, email_lower, data_json, updated_seq) VALUES (?, ?, ?, ?, ?)'
        );
        const baseSeq = Date.now();
        legacy.forEach((p, idx) => {
          if (!p?.id) return;
          const normPhone = String(p.phone || '').replace(/\D/g, '');
          const emailLower = String(p.email || '').trim().toLowerCase();
          stmt.run(String(p.id), normPhone, emailLower, JSON.stringify(p), baseSeq - idx);
        });
        markMigrated(db, 'migrated_patrons_v1');
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    }
  }

  // 6. Coupons
  if (!isMigrated(db, 'migrated_coupons_v1')) {
    const legacy = readLegacyJsonIfExists<any[]>(path.join(dataDir, 'coupons.json'));
    if (Array.isArray(legacy) && legacy.length > 0) {
      db.exec('BEGIN IMMEDIATE');
      try {
        const stmt = db.prepare(
          'INSERT OR REPLACE INTO coupons (id, code, is_active, used_count, data_json) VALUES (?, ?, ?, ?, ?)'
        );
        for (const c of legacy) {
          if (!c?.code) continue;
          stmt.run(
            Number(c.id) || Date.now(),
            String(c.code).trim().toUpperCase(),
            c.is_active !== false ? 1 : 0,
            Number(c.used_count) || 0,
            JSON.stringify(c)
          );
        }
        markMigrated(db, 'migrated_coupons_v1');
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    }
  }

  // 7. Contacts & Newsletter
  if (!isMigrated(db, 'migrated_contacts_v1')) {
    const legacy = readLegacyJsonIfExists<any[]>(path.join(dataDir, 'contacts.json'));
    if (Array.isArray(legacy) && legacy.length > 0) {
      const stmt = db.prepare('INSERT OR REPLACE INTO contacts (id, email, created_at, data_json) VALUES (?, ?, ?, ?)');
      for (const m of legacy) {
        if (m?.id) stmt.run(String(m.id), String(m.email || ''), String(m.createdAt || now), JSON.stringify(m));
      }
    }
    markMigrated(db, 'migrated_contacts_v1');
  }

  if (!isMigrated(db, 'migrated_newsletter_v1')) {
    const legacy = readLegacyJsonIfExists<any[]>(path.join(dataDir, 'newsletter.json'));
    if (Array.isArray(legacy) && legacy.length > 0) {
      const stmt = db.prepare('INSERT OR IGNORE INTO newsletter (email, ip, created_at) VALUES (?, ?, ?)');
      for (const n of legacy) {
        if (n?.email) stmt.run(String(n.email).toLowerCase(), String(n.ip || ''), String(n.createdAt || now));
      }
    }
    markMigrated(db, 'migrated_newsletter_v1');
  }

  // 8. Payment Vault tables
  if (!isMigrated(db, 'migrated_payment_claims_v1')) {
    const legacy = readLegacyJsonIfExists<any[]>(path.join(dataDir, 'payment_claims.json'));
    if (Array.isArray(legacy) && legacy.length > 0) {
      const stmt = db.prepare(
        'INSERT OR REPLACE INTO payment_claims (order_number, method, expected_amount, screenshot_hash, reference_id, sender_phone, verification_status, stock_deducted, created_at, data_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
      );
      for (const c of legacy) {
        if (!c?.orderNumber) continue;
        stmt.run(
          String(c.orderNumber),
          String(c.method || 'cod'),
          Number(c.expectedAmount) || 0,
          c.screenshotHash ? String(c.screenshotHash) : null,
          String(c.referenceId || ''),
          String(c.senderPhone || ''),
          String(c.verificationStatus || 'pending_verification'),
          c.stockDeducted ? 1 : 0,
          String(c.createdAt || now),
          JSON.stringify(c)
        );
      }
    }
    markMigrated(db, 'migrated_payment_claims_v1');
  }

  if (!isMigrated(db, 'migrated_payment_sms_v1')) {
    const legacy = readLegacyJsonIfExists<any[]>(path.join(dataDir, 'payment_sms_ledger.json'));
    if (Array.isArray(legacy) && legacy.length > 0) {
      const stmt = db.prepare(
        'INSERT OR IGNORE INTO payment_sms_ledger (id, sms_hash, channel, amount, sender_phone, reference_id, status, matched_order_number, received_at, data_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
      );
      for (const s of legacy) {
        if (!s?.id || !s?.smsHash) continue;
        stmt.run(
          String(s.id),
          String(s.smsHash),
          String(s.channel || 'unknown'),
          Number(s.amount) || 0,
          String(s.senderPhone || ''),
          String(s.referenceId || ''),
          String(s.status || 'unmatched'),
          s.matchedOrderNumber ? String(s.matchedOrderNumber) : null,
          String(s.receivedAt || now),
          JSON.stringify(s)
        );
      }
    }
    markMigrated(db, 'migrated_payment_sms_v1');
  }

  if (!isMigrated(db, 'migrated_payment_audit_v1')) {
    const legacy = readLegacyJsonIfExists<any[]>(path.join(dataDir, 'payment_audit.json'));
    if (Array.isArray(legacy) && legacy.length > 0) {
      const stmt = db.prepare(
        'INSERT OR IGNORE INTO payment_audit (seq, id, timestamp, event, order_number, method, amount, actor, ip, details, prev_hash, entry_hash) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
      );
      for (const a of legacy) {
        if (!a?.seq || !a?.id) continue;
        stmt.run(
          Number(a.seq),
          String(a.id),
          String(a.timestamp || now),
          String(a.event || ''),
          String(a.orderNumber || ''),
          String(a.method || ''),
          Number(a.amount) || 0,
          String(a.actor || 'system'),
          String(a.ip || ''),
          String(a.details || ''),
          String(a.prevHash || ''),
          String(a.entryHash || '')
        );
      }
    }
    markMigrated(db, 'migrated_payment_audit_v1');
  }

  if (!isMigrated(db, 'migrated_security_v1')) {
    const secState = readLegacyJsonIfExists<any>(path.join(dataDir, 'admin_security.json'));
    if (secState) {
      db.prepare('INSERT OR REPLACE INTO security_kv (key, value_json, updated_at) VALUES (?, ?, ?)').run(
        'admin_security',
        JSON.stringify(secState),
        now
      );
    }
    const secLogs = readLegacyJsonIfExists<any[]>(path.join(dataDir, 'security_logs.json'));
    if (Array.isArray(secLogs)) {
      db.prepare('INSERT OR REPLACE INTO security_kv (key, value_json, updated_at) VALUES (?, ?, ?)').run(
        'security_logs',
        JSON.stringify(secLogs),
        now
      );
    }
    markMigrated(db, 'migrated_security_v1');
  }
}

export function getSqlDb(): SqliteDatabaseLike | null {
  if (g.__LV_SQLITE_DB__ !== undefined && g.__LV_SQLITE_INIT_DONE__) {
    return g.__LV_SQLITE_DB__;
  }

  const sqlite = loadBuiltinSqlite();
  if (!sqlite) {
    g.__LV_SQLITE_DB__ = null;
    g.__LV_SQLITE_INIT_DONE__ = true;
    return null;
  }

  try {
    const dataDir = resolveDataDir();
    const dbPath = path.join(dataDir, 'lvenus.sqlite');
    const db = new sqlite.DatabaseSync(dbPath);
    initSchema(db);
    migrateLegacyJsonFiles(db, dataDir);
    g.__LV_SQLITE_DB__ = db;
    g.__LV_SQLITE_INIT_DONE__ = true;
    return db;
  } catch (err) {
    console.error('SQLite initialization error:', err);
    g.__LV_SQLITE_DB__ = null;
    g.__LV_SQLITE_INIT_DONE__ = true;
    return null;
  }
}

/**
 * Runs a database mutation inside an ACID IMMEDIATE SQLite transaction.
 */
export function runSqlTransaction<T>(fn: (db: SqliteDatabaseLike) => T): T | null {
  const db = getSqlDb();
  if (!db) return null;
  db.exec('BEGIN IMMEDIATE');
  try {
    const res = fn(db);
    db.exec('COMMIT');
    return res;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {}
    throw err;
  }
}

export interface SqlDatabaseTelemetry {
  engine: string;
  active: boolean;
  journalMode: string;
  dbSizeKb: number;
  counts: {
    products: number;
    categories: number;
    orders: number;
    patrons: number;
    coupons: number;
    claims: number;
    smsLedger: number;
    auditEntries: number;
  };
}

export function getSqlDatabaseTelemetry(): SqlDatabaseTelemetry {
  const db = getSqlDb();
  const dataDir = resolveDataDir();
  const dbPath = path.join(dataDir, 'lvenus.sqlite');

  if (!db) {
    return {
      engine: 'JSON Fallback (node:sqlite unavailable)',
      active: false,
      journalMode: 'file',
      dbSizeKb: 0,
      counts: {
        products: 0,
        categories: 0,
        orders: 0,
        patrons: 0,
        coupons: 0,
        claims: 0,
        smsLedger: 0,
        auditEntries: 0,
      },
    };
  }

  const count = (tbl: string): number => {
    const row = db.prepare(`SELECT COUNT(*) AS cnt FROM ${tbl}`).get();
    return Number(row?.cnt || 0);
  };

  let sizeBytes = 0;
  try {
    if (fs.existsSync(dbPath)) {
      sizeBytes = fs.statSync(dbPath).size;
    }
  } catch {}

  const jm = db.prepare('PRAGMA journal_mode').get();

  return {
    engine: 'SQLite WAL (ACID Relational DB)',
    active: true,
    journalMode: String(jm?.journal_mode || 'wal').toUpperCase(),
    dbSizeKb: Math.round((sizeBytes / 1024) * 10) / 10,
    counts: {
      products: count('products'),
      categories: count('categories'),
      orders: count('orders'),
      patrons: count('patrons'),
      coupons: count('coupons'),
      claims: count('payment_claims'),
      smsLedger: count('payment_sms_ledger'),
      auditEntries: count('payment_audit'),
    },
  };
}
