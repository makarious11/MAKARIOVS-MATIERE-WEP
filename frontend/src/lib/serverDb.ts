// ============================================================
// L'VENUS — Persistent Server Database (SQLite WAL ACID Engine)
// Indexed relational queries, atomic transactions & JSON fallback.
// ============================================================

import fs from 'fs';
import path from 'path';
import { CANONICAL_PERFUMES, MAISON_CATEGORIES, PerfumeData, MaisonCategory } from './catalog';
import { PatronProfile } from './patronAuth';
import { MaisonOrder } from './orders';
import { getSqlDb, resolveDataDir, runSqlTransaction } from './sqlDatabase';

const SERVER_SEED_PATRONS: PatronProfile[] = [
  {
    id: 'patron_1',
    name: 'أحمد محمود القاضي',
    phone: '01012345678',
    email: 'ahmed.kadi@al-maison.eg',
    governorate: 'Cairo',
    city: 'New Cairo — Choueifat',
    address: 'Villa 14, 2nd Settlement',
    registeredAt: '2026',
  },
  {
    id: 'patron_2',
    name: 'فاطمة الزهراء الشريف',
    phone: '01129876543',
    email: 'fatma.elsharif@luxury.eg',
    governorate: 'Alexandria',
    city: 'Smouha',
    address: 'Building 18, Victor Emmanuel',
    registeredAt: '2026',
  },
];

const CATALOG_FILE = () => path.join(resolveDataDir(), 'catalog.json');
const CATEGORIES_FILE = () => path.join(resolveDataDir(), 'categories.json');
const ORDERS_FILE = () => path.join(resolveDataDir(), 'orders.json');
const PATRONS_FILE = () => path.join(resolveDataDir(), 'patrons.json');
const REVIEWS_FILE = () => path.join(resolveDataDir(), 'reviews.json');
const COUPONS_FILE = () => path.join(resolveDataDir(), 'coupons.json');
const CONTACTS_FILE = () => path.join(resolveDataDir(), 'contacts.json');
const NEWSLETTER_FILE = () => path.join(resolveDataDir(), 'newsletter.json');

function readJsonFile<T>(filePath: string, fallback: T): T {
  try {
    if (!fs.existsSync(filePath)) {
      fs.writeFileSync(filePath, JSON.stringify(fallback, null, 2), 'utf8');
      return fallback;
    }
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    return parsed !== null && parsed !== undefined ? parsed : fallback;
  } catch {
    return fallback;
  }
}

function writeJsonFile<T>(filePath: string, data: T): void {
  try {
    const dir = path.dirname(filePath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
    fs.renameSync(tmpPath, filePath);
  } catch (err) {
    console.error(`Error writing ${filePath}:`, err);
  }
}

// ==========================================
// 1. Catalog & Products Persistence
// ==========================================
export function getServerCatalog(): PerfumeData[] {
  const db = getSqlDb();
  if (!db) return readJsonFile<PerfumeData[]>(CATALOG_FILE(), CANONICAL_PERFUMES);

  let rows = db.prepare('SELECT data_json FROM products ORDER BY id ASC').all();
  if (rows.length === 0) {
    const seededMeta = db.prepare("SELECT value FROM db_meta WHERE key = 'seeded_catalog'").get();
    if (!seededMeta) {
      const now = new Date().toISOString();
      runSqlTransaction((tx) => {
        const stmt = tx.prepare(
          'INSERT OR REPLACE INTO products (id, slug, category_slug, is_hidden, featured_on_home, data_json, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
        );
        for (const p of CANONICAL_PERFUMES) {
          stmt.run(
            p.id,
            p.slug,
            p.category_slug || 'parfums',
            p.is_hidden === true ? 1 : 0,
            p.featured_on_home !== false ? 1 : 0,
            JSON.stringify(p),
            now
          );
        }
        tx.prepare("INSERT OR REPLACE INTO db_meta (key, value) VALUES ('seeded_catalog', '1')").run();
      });
      rows = db.prepare('SELECT data_json FROM products ORDER BY id ASC').all();
    }
  }
  return rows.map((r) => JSON.parse(r.data_json) as PerfumeData);
}

export function saveServerProduct(product: PerfumeData): PerfumeData[] {
  const db = getSqlDb();
  if (!db) {
    const current = readJsonFile<PerfumeData[]>(CATALOG_FILE(), CANONICAL_PERFUMES);
    const idx = current.findIndex((p) => p.id === product.id || p.slug === product.slug);
    const updated = idx >= 0 ? current.map((p, i) => (i === idx ? product : p)) : [product, ...current];
    writeJsonFile(CATALOG_FILE(), updated);
    return updated;
  }

  getServerCatalog(); // Ensure initial seed ran
  const now = new Date().toISOString();
  runSqlTransaction((tx) => {
    const existing = tx.prepare('SELECT id FROM products WHERE id = ? OR slug = ?').get(product.id, product.slug);
    const targetId = existing ? Number(existing.id) : product.id;
    const normalized = { ...product, id: targetId };
    tx.prepare(
      'INSERT OR REPLACE INTO products (id, slug, category_slug, is_hidden, featured_on_home, data_json, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).run(
      targetId,
      normalized.slug,
      normalized.category_slug || 'parfums',
      normalized.is_hidden === true ? 1 : 0,
      normalized.featured_on_home !== false ? 1 : 0,
      JSON.stringify(normalized),
      now
    );
  });
  return getServerCatalog();
}

export function deleteServerProduct(id: number): PerfumeData[] {
  const db = getSqlDb();
  if (!db) {
    const updated = readJsonFile<PerfumeData[]>(CATALOG_FILE(), CANONICAL_PERFUMES).filter((p) => p.id !== id);
    writeJsonFile(CATALOG_FILE(), updated);
    return updated;
  }
  db.prepare('DELETE FROM products WHERE id = ?').run(id);
  return getServerCatalog();
}

export function getServerProductBySlug(slug: string): PerfumeData | undefined {
  const db = getSqlDb();
  if (!db) {
    return getServerCatalog().find((p) => p.slug === slug);
  }
  getServerCatalog();
  const row = db.prepare('SELECT data_json FROM products WHERE slug = ?').get(slug);
  return row ? (JSON.parse(row.data_json) as PerfumeData) : undefined;
}

// ==========================================
// 2. Reviews Persistence
// ==========================================
export interface ServerReview {
  id: number;
  product_slug: string;
  product_id?: number | string;
  name: string;
  rating: number;
  body_en: string;
  body_ar: string;
  date: string;
  verified?: boolean;
}

export function getServerReviews(productSlug?: string): ServerReview[] {
  const db = getSqlDb();
  if (!db) {
    const all = readJsonFile<ServerReview[]>(REVIEWS_FILE(), []);
    return productSlug ? all.filter((r) => r.product_slug === productSlug) : all;
  }
  const rows = productSlug
    ? db.prepare('SELECT data_json FROM reviews WHERE product_slug = ? ORDER BY id DESC').all(productSlug)
    : db.prepare('SELECT data_json FROM reviews ORDER BY id DESC').all();
  const tableReviews = rows.map((r) => JSON.parse(r.data_json) as ServerReview);

  // Merge any reviews stored inside products.data_json (e.g., seeded/admin edits) without duplicates
  const seenIds = new Set(tableReviews.map((r) => String(r.id)));
  const seenKeys = new Set(
    tableReviews.map((r) => `${r.product_slug}::${r.name.trim().toLowerCase()}::${(r.body_ar || r.body_en || '').trim().toLowerCase()}`)
  );

  const catalog = getServerCatalog();
  const merged = [...tableReviews];
  for (const prod of catalog) {
    if (productSlug && prod.slug !== productSlug) continue;
    for (const r of prod.reviews || []) {
      const idKey = String(r.id);
      const body = (r.body_ar || r.body_en || '').trim().toLowerCase();
      const contentKey = `${prod.slug}::${String(r.name || '').trim().toLowerCase()}::${body}`;
      if (seenIds.has(idKey) || seenKeys.has(contentKey)) continue;
      seenIds.add(idKey);
      seenKeys.add(contentKey);
      merged.push({
        id: Number(r.id) || Date.now(),
        product_slug: prod.slug,
        product_id: prod.id,
        name: r.name,
        rating: Number(r.rating) || 5,
        body_en: r.body_en || r.body_ar || '',
        body_ar: r.body_ar || r.body_en || '',
        date: r.date || '',
      });
    }
  }
  return merged.sort((a, b) => Number(b.id) - Number(a.id));
}

export function addServerReview(
  slug: string,
  review: { name: string; rating: number; body_ar: string; body_en: string; product_id?: number | string; verified?: boolean }
): { product: PerfumeData | null; review: ServerReview } {
  const db = getSqlDb();
  const newRev: ServerReview = {
    id: Date.now(),
    product_slug: slug,
    product_id: review.product_id,
    name: review.name.trim(),
    rating: Math.min(5, Math.max(1, Number(review.rating) || 5)),
    date: new Date().toISOString().split('T')[0],
    body_en: review.body_en.trim(),
    body_ar: review.body_ar.trim(),
    verified: Boolean(review.verified),
  };

  if (!db) {
    const catalog = readJsonFile<PerfumeData[]>(CATALOG_FILE(), CANONICAL_PERFUMES);
    const prodIdx = catalog.findIndex((p) => p.slug === slug || (review.product_id && p.id === review.product_id));
    if (!newRev.product_id && prodIdx >= 0) newRev.product_id = catalog[prodIdx].id;
    const allReviews = readJsonFile<ServerReview[]>(REVIEWS_FILE(), []);
    writeJsonFile(REVIEWS_FILE(), [newRev, ...allReviews]);
    let updatedProduct: PerfumeData | null = null;
    if (prodIdx >= 0) {
      catalog[prodIdx].reviews = [newRev, ...(catalog[prodIdx].reviews || [])];
      writeJsonFile(CATALOG_FILE(), catalog);
      updatedProduct = catalog[prodIdx];
    }
    return { product: updatedProduct, review: newRev };
  }

  let updatedProduct: PerfumeData | null = null;
  runSqlTransaction((tx) => {
    const prodRow = tx.prepare('SELECT id, data_json FROM products WHERE slug = ?').get(slug);
    if (prodRow) {
      const prod = JSON.parse(prodRow.data_json) as PerfumeData;
      newRev.product_id = prod.id;
      prod.reviews = [newRev, ...(prod.reviews || [])];
      tx.prepare('UPDATE products SET data_json = ?, updated_at = ? WHERE id = ?').run(
        JSON.stringify(prod),
        new Date().toISOString(),
        prod.id
      );
      updatedProduct = prod;
    }
    tx.prepare('INSERT INTO reviews (id, product_slug, rating, created_at, data_json) VALUES (?, ?, ?, ?, ?)').run(
      newRev.id,
      slug,
      newRev.rating,
      newRev.date,
      JSON.stringify(newRev)
    );
  });

  return { product: updatedProduct, review: newRev };
}

export function deleteServerReview(slug: string, reviewId: number): PerfumeData | null {
  const db = getSqlDb();
  if (!db) {
    const allReviews = readJsonFile<ServerReview[]>(REVIEWS_FILE(), []).filter((r) => r.id !== reviewId);
    writeJsonFile(REVIEWS_FILE(), allReviews);
    const catalog = readJsonFile<PerfumeData[]>(CATALOG_FILE(), CANONICAL_PERFUMES);
    const prodIdx = catalog.findIndex((p) => p.slug === slug);
    if (prodIdx >= 0) {
      catalog[prodIdx].reviews = (catalog[prodIdx].reviews || []).filter((r) => r.id !== reviewId);
      writeJsonFile(CATALOG_FILE(), catalog);
      return catalog[prodIdx];
    }
    return null;
  }

  let updatedProduct: PerfumeData | null = null;
  runSqlTransaction((tx) => {
    tx.prepare('DELETE FROM reviews WHERE id = ?').run(reviewId);
    const prodRow = tx.prepare('SELECT id, data_json FROM products WHERE slug = ?').get(slug);
    if (prodRow) {
      const prod = JSON.parse(prodRow.data_json) as PerfumeData;
      prod.reviews = (prod.reviews || []).filter((r) => r.id !== reviewId);
      tx.prepare('UPDATE products SET data_json = ?, updated_at = ? WHERE id = ?').run(
        JSON.stringify(prod),
        new Date().toISOString(),
        prod.id
      );
      updatedProduct = prod;
    }
  });
  return updatedProduct;
}

// ------------------------------------------
// 2b. Pending (moderated) public reviews
// Public submissions are stored here and only published after admin approval.
// ------------------------------------------
export interface PendingReview extends ServerReview {
  submitted_at: string;
}

const PENDING_REVIEWS_FILE = () => path.join(resolveDataDir(), 'pending_reviews.json');
const PENDING_REVIEWS_KEY = 'pending_reviews';
const MAX_PENDING_REVIEWS = 200;

function readPendingReviews(): PendingReview[] {
  const db = getSqlDb();
  if (db) {
    try {
      const row = db.prepare('SELECT value_json FROM security_kv WHERE key = ?').get(PENDING_REVIEWS_KEY);
      const parsed = row?.value_json ? JSON.parse(row.value_json) : [];
      return Array.isArray(parsed) ? (parsed as PendingReview[]) : [];
    } catch {
      return [];
    }
  }
  return readJsonFile<PendingReview[]>(PENDING_REVIEWS_FILE(), []);
}

function writePendingReviews(list: PendingReview[]): void {
  const trimmed = list.slice(0, MAX_PENDING_REVIEWS);
  const db = getSqlDb();
  if (db) {
    db.prepare('INSERT OR REPLACE INTO security_kv (key, value_json, updated_at) VALUES (?, ?, ?)').run(
      PENDING_REVIEWS_KEY,
      JSON.stringify(trimmed),
      new Date().toISOString()
    );
    return;
  }
  writeJsonFile(PENDING_REVIEWS_FILE(), trimmed);
}

export function getPendingReviews(): PendingReview[] {
  return readPendingReviews();
}

export function addPendingReview(
  slug: string,
  review: { name: string; rating: number; body_ar: string; body_en: string; product_id?: number | string; verified?: boolean }
): PendingReview {
  const pending: PendingReview = {
    id: Date.now() * 1000 + Math.floor(Math.random() * 1000),
    product_slug: slug,
    product_id: review.product_id,
    name: review.name.trim(),
    rating: Math.min(5, Math.max(1, Number(review.rating) || 5)),
    date: new Date().toISOString().split('T')[0],
    body_en: review.body_en.trim(),
    body_ar: review.body_ar.trim(),
    verified: Boolean(review.verified),
    submitted_at: new Date().toISOString(),
  };
  writePendingReviews([pending, ...readPendingReviews()]);
  return pending;
}

export function approvePendingReview(id: number): { product: PerfumeData | null; review: ServerReview } | null {
  const list = readPendingReviews();
  const target = list.find((r) => r.id === id);
  if (!target) return null;
  writePendingReviews(list.filter((r) => r.id !== id));
  return addServerReview(target.product_slug, {
    name: target.name,
    rating: target.rating,
    body_ar: target.body_ar,
    body_en: target.body_en,
    product_id: target.product_id,
    verified: target.verified,
  });
}

export function rejectPendingReview(id: number): boolean {
  const list = readPendingReviews();
  if (!list.some((r) => r.id === id)) return false;
  writePendingReviews(list.filter((r) => r.id !== id));
  return true;
}

// ==========================================
// 3. Orders Persistence (Indexed ACID Table)
// ==========================================
export function getServerOrders(): MaisonOrder[] {
  const db = getSqlDb();
  if (!db) return readJsonFile<MaisonOrder[]>(ORDERS_FILE(), []);
  const rows = db.prepare('SELECT data_json FROM orders ORDER BY created_seq DESC').all();
  return rows.map((r) => JSON.parse(r.data_json) as MaisonOrder);
}

export function saveServerOrder(order: MaisonOrder): MaisonOrder[] {
  const db = getSqlDb();
  if (!db) {
    const current = readJsonFile<MaisonOrder[]>(ORDERS_FILE(), []);
    const idx = current.findIndex((o) => o.id === order.id);
    const updated = idx >= 0 ? current.map((o, i) => (i === idx ? order : o)) : [order, ...current];
    writeJsonFile(ORDERS_FILE(), updated);
    return updated;
  }

  runSqlTransaction((tx) => {
    const existing = tx.prepare('SELECT created_seq FROM orders WHERE id = ?').get(order.id);
    const seq = existing ? Number(existing.created_seq) : Date.now();
    tx.prepare(
      'INSERT OR REPLACE INTO orders (id, phone, status, payment_method, payment_status, payment_ref, total, order_date, created_seq, data_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(
      order.id,
      order.phone || '',
      order.status || 'Processing',
      order.payment || 'COD',
      order.paymentStatus || 'pending',
      order.paymentRef || null,
      Number(order.total) || 0,
      order.date || '',
      seq,
      JSON.stringify(order)
    );
  });

  return getServerOrders();
}

export function updateServerOrderStatus(orderId: string, status: MaisonOrder['status']): MaisonOrder[] {
  const db = getSqlDb();
  if (!db) {
    const current = readJsonFile<MaisonOrder[]>(ORDERS_FILE(), []);
    const updated = current.map((o) => (o.id === orderId ? { ...o, status } : o));
    writeJsonFile(ORDERS_FILE(), updated);
    return updated;
  }

  runSqlTransaction((tx) => {
    const row = tx.prepare('SELECT data_json FROM orders WHERE id = ?').get(orderId);
    if (row) {
      const ord = JSON.parse(row.data_json) as MaisonOrder;
      ord.status = status;
      tx.prepare('UPDATE orders SET status = ?, data_json = ? WHERE id = ?').run(
        status,
        JSON.stringify(ord),
        orderId
      );
    }
  });
  return getServerOrders();
}

export function updateServerOrderPayment(
  orderId: string,
  patch: Partial<Pick<MaisonOrder, 'status' | 'paymentStatus' | 'paymentRef' | 'paymentSenderPhone' | 'paymentVerifiedAt'>>
): MaisonOrder | null {
  const db = getSqlDb();
  if (!db) {
    const current = readJsonFile<MaisonOrder[]>(ORDERS_FILE(), []);
    let updatedOrder: MaisonOrder | null = null;
    const updated = current.map((o) => {
      if (o.id === orderId) {
        updatedOrder = { ...o, ...patch };
        return updatedOrder;
      }
      return o;
    });
    if (updatedOrder) writeJsonFile(ORDERS_FILE(), updated);
    return updatedOrder;
  }

  let result: MaisonOrder | null = null;
  runSqlTransaction((tx) => {
    const row = tx.prepare('SELECT data_json FROM orders WHERE id = ?').get(orderId);
    if (row) {
      const ord = { ...(JSON.parse(row.data_json) as MaisonOrder), ...patch };
      tx.prepare(
        'UPDATE orders SET status = ?, payment_status = ?, payment_ref = ?, data_json = ? WHERE id = ?'
      ).run(
        ord.status,
        ord.paymentStatus || 'pending',
        ord.paymentRef || null,
        JSON.stringify(ord),
        orderId
      );
      result = ord;
    }
  });
  return result;
}

/**
 * Atomically deducts stock inside an IMMEDIATE SQLite transaction.
 * Prevents race-condition overselling under high concurrency.
 */
export function decrementServerStock(
  items: Array<{ product_id: number; product_slug: string; variant_id: number; quantity: number }>
): void {
  const db = getSqlDb();
  if (!db) {
    const catalog = readJsonFile<PerfumeData[]>(CATALOG_FILE(), CANONICAL_PERFUMES);
    let changed = false;
    const updated = catalog.map((prod) => {
      const matchingLines = items.filter((i) => i.product_id === prod.id || i.product_slug === prod.slug);
      if (matchingLines.length === 0) return prod;
      const updatedVariants = (prod.variants || []).map((v) => {
        const line = matchingLines.find((i) => i.variant_id === v.id);
        if (!line) return v;
        changed = true;
        return { ...v, stock: Math.max(0, (v.stock ?? 0) - line.quantity) };
      });
      return { ...prod, variants: updatedVariants };
    });
    if (changed) writeJsonFile(CATALOG_FILE(), updated);
    return;
  }

  const now = new Date().toISOString();
  runSqlTransaction((tx) => {
    const rows = tx.prepare('SELECT id, slug, data_json FROM products').all();
    for (const row of rows) {
      const prod = JSON.parse(row.data_json) as PerfumeData;
      const matchingLines = items.filter((i) => i.product_id === prod.id || i.product_slug === prod.slug);
      if (matchingLines.length === 0) continue;

      let prodChanged = false;
      const updatedVariants = (prod.variants || []).map((v) => {
        const line = matchingLines.find((i) => i.variant_id === v.id);
        if (!line) return v;
        prodChanged = true;
        return { ...v, stock: Math.max(0, (v.stock ?? 0) - line.quantity) };
      });

      if (prodChanged) {
        prod.variants = updatedVariants;
        tx.prepare('UPDATE products SET data_json = ?, updated_at = ? WHERE id = ?').run(
          JSON.stringify(prod),
          now,
          prod.id
        );
      }
    }
  });
}

export function deleteServerOrder(orderId: string): MaisonOrder[] {
  const db = getSqlDb();
  if (!db) {
    const updated = readJsonFile<MaisonOrder[]>(ORDERS_FILE(), []).filter((o) => o.id !== orderId);
    writeJsonFile(ORDERS_FILE(), updated);
    return updated;
  }
  db.prepare('DELETE FROM orders WHERE id = ?').run(orderId);
  return getServerOrders();
}

// ==========================================
// 4. Patrons / Customers Persistence
// ==========================================
export type ServerPatronRecord = PatronProfile & {
  passwordHash?: string;
};

export function getServerPatrons(): ServerPatronRecord[] {
  const db = getSqlDb();
  if (!db) return readJsonFile<ServerPatronRecord[]>(PATRONS_FILE(), SERVER_SEED_PATRONS);

  let rows = db.prepare('SELECT data_json FROM patrons ORDER BY updated_seq DESC').all();
  if (rows.length === 0) {
    const seededMeta = db.prepare("SELECT value FROM db_meta WHERE key = 'seeded_patrons'").get();
    if (!seededMeta) {
      runSqlTransaction((tx) => {
        const stmt = tx.prepare(
          'INSERT OR REPLACE INTO patrons (id, norm_phone, email_lower, data_json, updated_seq) VALUES (?, ?, ?, ?, ?)'
        );
        SERVER_SEED_PATRONS.forEach((p, idx) => {
          stmt.run(
            p.id,
            String(p.phone || '').replace(/\D/g, ''),
            String(p.email || '').trim().toLowerCase(),
            JSON.stringify(p),
            Date.now() - idx
          );
        });
        tx.prepare("INSERT OR REPLACE INTO db_meta (key, value) VALUES ('seeded_patrons', '1')").run();
      });
      rows = db.prepare('SELECT data_json FROM patrons ORDER BY updated_seq DESC').all();
    }
  }
  return rows.map((r) => JSON.parse(r.data_json) as ServerPatronRecord);
}

export function saveServerPatron(profile: ServerPatronRecord): ServerPatronRecord[] {
  const db = getSqlDb();
  const normPhone = (profile.phone || '').replace(/\D/g, '');
  const emailLower = (profile.email || '').trim().toLowerCase();

  if (!db) {
    const current = readJsonFile<ServerPatronRecord[]>(PATRONS_FILE(), SERVER_SEED_PATRONS);
    const idx = current.findIndex(
      (p) =>
        (normPhone && (p.phone || '').replace(/\D/g, '') === normPhone) ||
        (emailLower && p.email && emailLower === p.email.toLowerCase())
    );
    let updated: ServerPatronRecord[];
    if (idx >= 0) {
      updated = [...current];
      updated[idx] = {
        ...updated[idx],
        ...profile,
        passwordHash: profile.passwordHash || updated[idx].passwordHash,
      };
    } else {
      updated = [profile, ...current];
    }
    writeJsonFile(PATRONS_FILE(), updated);
    return updated;
  }

  getServerPatrons();
  runSqlTransaction((tx) => {
    const existingRow =
      (normPhone && tx.prepare('SELECT id, data_json FROM patrons WHERE norm_phone = ?').get(normPhone)) ||
      (emailLower && tx.prepare('SELECT id, data_json FROM patrons WHERE email_lower = ?').get(emailLower));

    if (existingRow) {
      const existing = JSON.parse(existingRow.data_json) as ServerPatronRecord;
      const merged: ServerPatronRecord = {
        ...existing,
        ...profile,
        id: existing.id,
        passwordHash: profile.passwordHash || existing.passwordHash,
      };
      tx.prepare(
        'UPDATE patrons SET norm_phone = ?, email_lower = ?, data_json = ?, updated_seq = ? WHERE id = ?'
      ).run(
        (merged.phone || '').replace(/\D/g, ''),
        (merged.email || '').trim().toLowerCase(),
        JSON.stringify(merged),
        Date.now(),
        existing.id
      );
    } else {
      tx.prepare(
        'INSERT OR REPLACE INTO patrons (id, norm_phone, email_lower, data_json, updated_seq) VALUES (?, ?, ?, ?, ?)'
      ).run(profile.id, normPhone, emailLower, JSON.stringify(profile), Date.now());
    }
  });

  return getServerPatrons();
}

// ==========================================
// 5. Categories Persistence
// ==========================================
export function getServerCategories(): MaisonCategory[] {
  const db = getSqlDb();
  if (!db) return readJsonFile<MaisonCategory[]>(CATEGORIES_FILE(), MAISON_CATEGORIES);

  let rows = db.prepare('SELECT data_json FROM categories ORDER BY sort_order ASC').all();
  if (rows.length === 0) {
    const seededMeta = db.prepare("SELECT value FROM db_meta WHERE key = 'seeded_categories'").get();
    if (!seededMeta) {
      const now = new Date().toISOString();
      runSqlTransaction((tx) => {
        const stmt = tx.prepare(
          'INSERT OR REPLACE INTO categories (slug, id, sort_order, is_active, data_json, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
        );
        for (const c of MAISON_CATEGORIES) {
          stmt.run(c.slug, c.id, c.sort_order, c.is_active !== false ? 1 : 0, JSON.stringify(c), now);
        }
        tx.prepare("INSERT OR REPLACE INTO db_meta (key, value) VALUES ('seeded_categories', '1')").run();
      });
      rows = db.prepare('SELECT data_json FROM categories ORDER BY sort_order ASC').all();
    }
  }
  return rows.map((r) => JSON.parse(r.data_json) as MaisonCategory);
}

export function saveServerCategory(cat: MaisonCategory): MaisonCategory[] {
  const db = getSqlDb();
  if (!db) {
    const current = readJsonFile<MaisonCategory[]>(CATEGORIES_FILE(), MAISON_CATEGORIES);
    const idx = current.findIndex((c) => c.id === cat.id || c.slug === cat.slug);
    const updated = idx >= 0 ? current.map((c, i) => (i === idx ? cat : c)) : [...current, cat];
    writeJsonFile(CATEGORIES_FILE(), updated);
    return updated;
  }

  getServerCategories();
  db.prepare(
    'INSERT OR REPLACE INTO categories (slug, id, sort_order, is_active, data_json, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(
    cat.slug,
    cat.id,
    cat.sort_order || 1,
    cat.is_active !== false ? 1 : 0,
    JSON.stringify(cat),
    new Date().toISOString()
  );
  return getServerCategories();
}

export function deleteServerCategory(slug: string): MaisonCategory[] {
  const db = getSqlDb();
  if (!db) {
    const updated = readJsonFile<MaisonCategory[]>(CATEGORIES_FILE(), MAISON_CATEGORIES).filter(
      (c) => c.slug !== slug && c.id !== slug
    );
    writeJsonFile(CATEGORIES_FILE(), updated);
    return updated;
  }
  db.prepare('DELETE FROM categories WHERE slug = ? OR id = ?').run(slug, slug);
  return getServerCategories();
}

// ==========================================
// 6. Coupons & Promo Codes Persistence
// ==========================================
export interface ServerCoupon {
  id: number;
  code: string;
  type: 'percent' | 'fixed';
  value: number;
  min_order: number;
  max_uses: number | null;
  used_count: number;
  is_active: boolean;
  allowed_payment_methods?: Array<'cod' | 'instapay' | 'vodafone_cash' | 'card'>;
  description?: string;
  created_at: string;
}

export const INITIAL_COUPONS: ServerCoupon[] = [
  {
    id: 1,
    code: 'MAKARIOVS10',
    type: 'percent',
    value: 10,
    min_order: 1000,
    max_uses: 500,
    used_count: 14,
    is_active: true,
    description: 'خصم 10% ترحيبي لرواد الدار الجدد',
    created_at: '2026-11-01',
  },
  {
    id: 2,
    code: 'MAISON20',
    type: 'percent',
    value: 20,
    min_order: 3000,
    max_uses: 200,
    used_count: 8,
    is_active: true,
    description: 'خصم 20% للطلبات الملكية فوق 3000 جنيه',
    created_at: '2026-11-10',
  },
  {
    id: 3,
    code: 'EXTRAIT500',
    type: 'fixed',
    value: 500,
    min_order: 4000,
    max_uses: 100,
    used_count: 22,
    is_active: true,
    description: 'خصم فوري 500 جنيه على طلبات المجموعات والعطور',
    created_at: '2026-11-15',
  },
  {
    id: 4,
    code: 'LVENUS10',
    type: 'percent',
    value: 10,
    min_order: 500,
    max_uses: 1000,
    used_count: 5,
    is_active: true,
    allowed_payment_methods: ['instapay', 'vodafone_cash'],
    description: 'كود خصم 10% — للدفع عبر إنستا باي أو فودافون كاش فقط',
    created_at: '2026-11-20',
  },
];

export function getServerCoupons(): ServerCoupon[] {
  const db = getSqlDb();
  if (!db) return readJsonFile<ServerCoupon[]>(COUPONS_FILE(), INITIAL_COUPONS);

  let rows = db.prepare('SELECT data_json FROM coupons ORDER BY id DESC').all();
  if (rows.length === 0) {
    const seededMeta = db.prepare("SELECT value FROM db_meta WHERE key = 'seeded_coupons'").get();
    if (!seededMeta) {
      runSqlTransaction((tx) => {
        const stmt = tx.prepare(
          'INSERT OR REPLACE INTO coupons (id, code, is_active, used_count, data_json) VALUES (?, ?, ?, ?, ?)'
        );
        for (const c of INITIAL_COUPONS) {
          stmt.run(c.id, c.code, c.is_active ? 1 : 0, c.used_count, JSON.stringify(c));
        }
        tx.prepare("INSERT OR REPLACE INTO db_meta (key, value) VALUES ('seeded_coupons', '1')").run();
      });
      rows = db.prepare('SELECT data_json FROM coupons ORDER BY id DESC').all();
    }
  }
  return rows.map((r) => JSON.parse(r.data_json) as ServerCoupon);
}

export function saveServerCoupon(coupon: Partial<ServerCoupon> & { code: string }): ServerCoupon[] {
  const db = getSqlDb();
  const upperCode = coupon.code.trim().toUpperCase();

  if (!db) {
    const current = readJsonFile<ServerCoupon[]>(COUPONS_FILE(), INITIAL_COUPONS);
    const existingIdx = current.findIndex(
      (c) => (coupon.id && c.id === coupon.id) || c.code.toUpperCase() === upperCode
    );
    let updated: ServerCoupon[];
    if (existingIdx >= 0) {
      updated = [...current];
      updated[existingIdx] = {
        ...updated[existingIdx],
        ...coupon,
        code: upperCode,
        value: Number(coupon.value) || 10,
        min_order: Number(coupon.min_order) || 0,
        is_active: coupon.is_active !== false,
      };
    } else {
      const newCoupon: ServerCoupon = {
        id: coupon.id || Date.now(),
        code: upperCode,
        type: coupon.type || 'percent',
        value: Number(coupon.value) || 10,
        min_order: Number(coupon.min_order) || 0,
        max_uses: coupon.max_uses ? Number(coupon.max_uses) : null,
        used_count: Number(coupon.used_count) || 0,
        is_active: coupon.is_active !== false,
        description: coupon.description || '',
        created_at: new Date().toISOString().split('T')[0],
      };
      updated = [newCoupon, ...current];
    }
    writeJsonFile(COUPONS_FILE(), updated);
    return updated;
  }

  getServerCoupons();
  runSqlTransaction((tx) => {
    const existingRow =
      (coupon.id && tx.prepare('SELECT id, data_json FROM coupons WHERE id = ?').get(coupon.id)) ||
      tx.prepare('SELECT id, data_json FROM coupons WHERE code = ?').get(upperCode);

    if (existingRow) {
      const prev = JSON.parse(existingRow.data_json) as ServerCoupon;
      const merged: ServerCoupon = {
        ...prev,
        ...coupon,
        id: prev.id,
        code: upperCode,
        value: Number(coupon.value) || 10,
        min_order: Number(coupon.min_order) || 0,
        is_active: coupon.is_active !== false,
      };
      tx.prepare('UPDATE coupons SET code = ?, is_active = ?, used_count = ?, data_json = ? WHERE id = ?').run(
        merged.code,
        merged.is_active ? 1 : 0,
        merged.used_count,
        JSON.stringify(merged),
        merged.id
      );
    } else {
      const newCoupon: ServerCoupon = {
        id: coupon.id || Date.now(),
        code: upperCode,
        type: coupon.type || 'percent',
        value: Number(coupon.value) || 10,
        min_order: Number(coupon.min_order) || 0,
        max_uses: coupon.max_uses ? Number(coupon.max_uses) : null,
        used_count: Number(coupon.used_count) || 0,
        is_active: coupon.is_active !== false,
        description: coupon.description || '',
        created_at: new Date().toISOString().split('T')[0],
      };
      tx.prepare('INSERT INTO coupons (id, code, is_active, used_count, data_json) VALUES (?, ?, ?, ?, ?)').run(
        newCoupon.id,
        newCoupon.code,
        newCoupon.is_active ? 1 : 0,
        newCoupon.used_count,
        JSON.stringify(newCoupon)
      );
    }
  });

  return getServerCoupons();
}

export function deleteServerCoupon(id: number): ServerCoupon[] {
  const db = getSqlDb();
  if (!db) {
    const updated = readJsonFile<ServerCoupon[]>(COUPONS_FILE(), INITIAL_COUPONS).filter((c) => c.id !== id);
    writeJsonFile(COUPONS_FILE(), updated);
    return updated;
  }
  db.prepare('DELETE FROM coupons WHERE id = ?').run(id);
  return getServerCoupons();
}

export function incrementServerCouponUsage(code: string): void {
  const db = getSqlDb();
  const upper = code.trim().toUpperCase();
  if (!db) {
    const current = readJsonFile<ServerCoupon[]>(COUPONS_FILE(), INITIAL_COUPONS);
    const idx = current.findIndex((c) => c.code.toUpperCase() === upper);
    if (idx >= 0) {
      current[idx].used_count = (current[idx].used_count || 0) + 1;
      writeJsonFile(COUPONS_FILE(), current);
    }
    return;
  }

  runSqlTransaction((tx) => {
    const row = tx.prepare('SELECT id, data_json FROM coupons WHERE code = ?').get(upper);
    if (row) {
      const c = JSON.parse(row.data_json) as ServerCoupon;
      c.used_count = (c.used_count || 0) + 1;
      tx.prepare('UPDATE coupons SET used_count = ?, data_json = ? WHERE id = ?').run(
        c.used_count,
        JSON.stringify(c),
        c.id
      );
    }
  });
}

// ==========================================
// 7. Contact & Newsletter Submissions
// ==========================================
export interface ContactRecord {
  id: string;
  name: string;
  email: string;
  phone?: string;
  subject: string;
  message: string;
  ip: string;
  createdAt: string;
}

export function saveServerContact(entry: Omit<ContactRecord, 'id' | 'createdAt'>): ContactRecord {
  const rec: ContactRecord = {
    id: `msg_${Date.now()}`,
    ...entry,
    createdAt: new Date().toISOString(),
  };

  const db = getSqlDb();
  if (!db) {
    const current = readJsonFile<ContactRecord[]>(CONTACTS_FILE(), []);
    writeJsonFile(CONTACTS_FILE(), [rec, ...current].slice(0, 500));
    return rec;
  }

  db.prepare('INSERT INTO contacts (id, email, created_at, data_json) VALUES (?, ?, ?, ?)').run(
    rec.id,
    rec.email,
    rec.createdAt,
    JSON.stringify(rec)
  );
  return rec;
}

export function saveServerNewsletter(email: string, ip: string): void {
  const cleanEmail = email.trim().toLowerCase();
  const db = getSqlDb();
  if (!db) {
    const current = readJsonFile<Array<{ email: string; ip: string; createdAt: string }>>(NEWSLETTER_FILE(), []);
    if (!current.some((s) => s.email.toLowerCase() === cleanEmail)) {
      writeJsonFile(
        NEWSLETTER_FILE(),
        [{ email: cleanEmail, ip, createdAt: new Date().toISOString() }, ...current].slice(0, 2000)
      );
    }
    return;
  }

  db.prepare('INSERT OR IGNORE INTO newsletter (email, ip, created_at) VALUES (?, ?, ?)').run(
    cleanEmail,
    ip,
    new Date().toISOString()
  );
}
