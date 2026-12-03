// ============================================================
// L'VENUS — Owner Bot Non-Destructive Catalog & Alerts Engine
// 1) Executes Admin catalog/inventory/price/visibility commands
//    (STRICTLY NO DELETE CAPABILITY — safety enforced in code)
// 2) Aggregates Admin notifications & sends automatic Telegram
//    alerts for low/out-of-stock items and pending admin actions.
// ============================================================

import { CANONICAL_PERFUMES, PerfumeData, ProductVariant } from '@/lib/catalog';
import { getPaymentClaims } from '@/lib/paymentVault';
import { logSecurityEvent, sanitizeText } from '@/lib/security';
import { getSqlDb } from '@/lib/sqlDatabase';
import {
  getSentinelOverviewForAdmin,
  recordSentinelHealAction,
  sendTelegramOwnerMessage,
} from '@/lib/sentinel';
import {
  getServerCatalog,
  getServerCategories,
  getServerCoupons,
  getServerOrders,
  saveServerCoupon,
  saveServerProduct,
} from '@/lib/serverDb';

export type OwnerBotCommand =
  | {
      type: 'update_stock';
      productQuery: string;
      sizeMl?: number;
      mode: 'set' | 'add' | 'subtract';
      quantity: number;
    }
  | {
      type: 'update_price';
      productQuery: string;
      sizeMl?: number;
      price: number;
      compareAtPrice?: number | null;
    }
  | {
      type: 'set_visibility';
      productQuery: string;
      isHidden?: boolean;
      featuredOnHome?: boolean;
    }
  | {
      type: 'update_product_info';
      productQuery: string;
      name_ar?: string;
      name_en?: string;
      tagline_ar?: string;
      tagline_en?: string;
      story_ar?: string;
      story_en?: string;
      category_slug?: string;
    }
  | {
      type: 'add_variant';
      productQuery: string;
      size_ml: number;
      price: number;
      stock: number;
      compare_at_price?: number | null;
    }
  | {
      type: 'create_product';
      name_ar: string;
      name_en: string;
      category_slug?: string;
      price: number;
      size_ml?: number;
      stock?: number;
      tagline_ar?: string;
      tagline_en?: string;
    }
  | {
      type: 'upsert_coupon';
      code: string;
      discountType?: 'percent' | 'fixed';
      value?: number;
      minOrder?: number;
      maxUses?: number | null;
      isActive?: boolean;
      description?: string;
    }
  | {
      type: 'toggle_christmas_theme';
      enabled: boolean;
    };

export interface OwnerCommandResult {
  ok: boolean;
  executed: boolean;
  message: string;
  updatedSlug?: string;
}

const LOW_STOCK_THRESHOLD = 5;
const ALERT_COOLDOWN_MS = 30 * 60 * 1000;

const gAlerts = globalThis as unknown as {
  __LV_STOCK_ALERT_SENT__?: Map<string, number>;
};

function getAlertCooldownMap(): Map<string, number> {
  if (!gAlerts.__LV_STOCK_ALERT_SENT__) {
    gAlerts.__LV_STOCK_ALERT_SENT__ = new Map();
  }
  return gAlerts.__LV_STOCK_ALERT_SENT__;
}

/**
 * Checks affected product slugs/IDs and dispatches a Telegram alert
 * if any variant has dropped to low stock (<= 5) or out of stock (0).
 */
export async function notifyOwnerLowStockIfNeeded(
  affectedSlugsOrIds: Array<{ product_id?: number; product_slug?: string }>
): Promise<void> {
  try {
    const catalog = getServerCatalog();
    const seen = getAlertCooldownMap();
    const now = Date.now();
    const lines: string[] = [];

    for (const item of affectedSlugsOrIds) {
      const prod = catalog.find(
        (p) =>
          (item.product_slug && p.slug === item.product_slug) ||
          (item.product_id && p.id === item.product_id)
      );
      if (!prod) continue;

      for (const v of prod.variants || []) {
        const qty = Math.max(0, Number(v.stock ?? 0));
        if (qty > LOW_STOCK_THRESHOLD) continue;

        const key = `${prod.slug}:${v.id}:${qty === 0 ? 'zero' : 'low'}`;
        const lastSent = seen.get(key) || 0;
        if (now - lastSent < ALERT_COOLDOWN_MS) continue;

        seen.set(key, now);
        lines.push(
          qty === 0
            ? `❌ نفد تماماً: ${prod.name_ar} (${v.size_ml}ml) — الرصيد الآن 0`
            : `⚠️ مخزون منخفض: ${prod.name_ar} (${v.size_ml}ml) — متبقي ${qty} قطع فقط`
        );
      }
    }

    if (lines.length > 0) {
      await sendTelegramOwnerMessage(
        `🔔 تنبيه مخزون فوري (L’VENUS Admin):\n${lines.join('\n')}`
      );
    }
  } catch {}
}

/**
 * Aggregates all live Admin alerts & notifications (low/out-of-stock,
 * pending payment verification claims, pending orders, and Sentinel errors).
 */
export function buildAdminNotificationsReport(): {
  text: string;
  counts: {
    outOfStock: number;
    lowStock: number;
    pendingClaims: number;
    pendingOrders: number;
    openIncidents: number;
  };
} {
  const catalog = getServerCatalog();
  const orders = getServerOrders();
  const claims = getPaymentClaims();
  const sentinel = getSentinelOverviewForAdmin();

  const outOfStock: string[] = [];
  const lowStock: string[] = [];

  for (const p of catalog) {
    for (const v of p.variants || []) {
      const qty = Math.max(0, Number(v.stock ?? 0));
      if (qty === 0) outOfStock.push(`❌ ${p.name_ar} (${v.size_ml}ml)`);
      else if (qty <= LOW_STOCK_THRESHOLD) lowStock.push(`⚠️ ${p.name_ar} (${v.size_ml}ml): ${qty}`);
    }
  }

  const pendingClaims = claims.filter((c) => c.verificationStatus === 'pending_verification');
  const pendingOrders = orders.filter(
    (o) => o.status === 'Pending Payment' || o.status === 'Processing'
  );
  const openIncidents = sentinel.incidents.filter((i) => i.status !== 'resolved');

  const sections: string[] = ['🔔 إشعارات وتنبيهات لوحة الإدارة (Live Admin Alerts):'];

  if (outOfStock.length > 0) {
    sections.push(`\n🚨 منتجات نافدة (${outOfStock.length}):\n${outOfStock.slice(0, 10).join('\n')}`);
  }
  if (lowStock.length > 0) {
    sections.push(`\n⚠️ منتجات قريبة من النفاد (${lowStock.length}):\n${lowStock.slice(0, 10).join('\n')}`);
  }
  if (pendingClaims.length > 0) {
    const claimLines = pendingClaims
      .slice(0, 6)
      .map((c) => `• ${c.orderNumber}: ${c.expectedAmount} ج.م (${c.method})`);
    sections.push(`\n💳 تحويلات بانتظار المراجعة (${pendingClaims.length}):\n${claimLines.join('\n')}`);
  }
  if (pendingOrders.length > 0) {
    sections.push(`\n📦 طلبات نشطة قيد المتابعة/التجهيز: ${pendingOrders.length}`);
  }
  if (openIncidents.length > 0) {
    const incLines = openIncidents
      .slice(0, 5)
      .map((i) => `• [${i.severity}] ${i.errorType} (${i.route}) ×${i.occurrences}`);
    sections.push(`\n🛡️ تنبيهات السيستم المفتوحة (${openIncidents.length}):\n${incLines.join('\n')}`);
  }

  if (
    outOfStock.length === 0 &&
    lowStock.length === 0 &&
    pendingClaims.length === 0 &&
    openIncidents.length === 0
  ) {
    sections.push('\n✅ لا توجد أي تنبيهات أو نواقص حرجة حالياً — كل شيء يعمل بسلاسة!');
  }

  return {
    text: sections.join('\n'),
    counts: {
      outOfStock: outOfStock.length,
      lowStock: lowStock.length,
      pendingClaims: pendingClaims.length,
      pendingOrders: pendingOrders.length,
      openIncidents: openIncidents.length,
    },
  };
}

function normalizeArabicProductQuery(text: string): string {
  return text
    .toLowerCase()
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function findMatchingProduct(
  catalog: PerfumeData[],
  query: string
): { product?: PerfumeData; error?: string } {
  const q = query.trim().toLowerCase();
  if (!q) return { error: 'يرجى تحديد اسم المنتج أو الـ slug الخاص به.' };

  const exact = catalog.find(
    (p) =>
      p.slug.toLowerCase() === q ||
      String(p.id) === q ||
      p.name_ar.trim().toLowerCase() === q ||
      p.name_en.trim().toLowerCase() === q
  );
  if (exact) return { product: exact };

  const partial = catalog.filter(
    (p) =>
      p.slug.toLowerCase().includes(q) ||
      p.name_ar.toLowerCase().includes(q) ||
      p.name_en.toLowerCase().includes(q)
  );
  if (partial.length === 1) return { product: partial[0] };

  // Token-based Arabic/English fuzzy match (handles "الليب جلوس الخوخي", "نود خوخي", etc.)
  const normQ = normalizeArabicProductQuery(q);
  const queryAliases = normQ
    .replace(/الليب\s*جلوس|ليب\s*جلوس|جلوس|غلوس/g, 'اكسير الشفاه')
    .split(' ')
    .map((t) => t.replace(/^ال(?=\S{2,})/, ''))
    .filter((t) => t.length >= 2 && !['عطر', 'منتج', 'بتاع'].includes(t));

  if (queryAliases.length > 0) {
    const scored = catalog
      .map((p) => {
        const hay = normalizeArabicProductQuery(`${p.name_ar} ${p.name_en} ${p.slug}`);
        let score = 0;
        for (const tok of queryAliases) {
          if (hay.includes(tok)) score += 1;
        }
        return { product: p, score };
      })
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score);

    if (scored.length > 0) {
      const top = scored[0].score;
      const topMatches = scored.filter((x) => x.score === top).map((x) => x.product);
      if (topMatches.length === 1) return { product: topMatches[0] };
      if (topMatches.length > 1) {
        const names = topMatches.slice(0, 5).map((p) => `• ${p.name_ar} (${p.slug})`).join('\n');
        return { error: `يوجد أكثر من منتج مطابق للاسم:\n${names}\nمن فضلك حدد الاسم أو الـ slug بدقة.` };
      }
    }
  }

  if (partial.length > 1) {
    const names = partial.slice(0, 5).map((p) => `• ${p.name_ar} (${p.slug})`).join('\n');
    return { error: `يوجد أكثر من منتج مطابق للاسم:\n${names}\nمن فضلك حدد الاسم أو الـ slug بدقة.` };
  }

  return { error: `لم أجد منتجاً باسم "${query}" في الكتالوج.` };
}

function resolveTargetVariant(
  product: PerfumeData,
  sizeMl?: number
): { variant?: ProductVariant; error?: string } {
  const variants = product.variants || [];
  if (variants.length === 0) {
    return { error: `المنتج "${product.name_ar}" لا يحتوي على أحجام (variants) بعد.` };
  }
  if (sizeMl !== undefined && Number.isFinite(sizeMl) && sizeMl > 0) {
    const found = variants.find((v) => Number(v.size_ml) === Number(sizeMl));
    if (!found) {
      const avail = variants.map((v) => `${v.size_ml}ml`).join('، ');
      return {
        error: `الحجم ${sizeMl}ml غير موجود في "${product.name_ar}". الأحجام المتاحة: ${avail}.`,
      };
    }
    return { variant: found };
  }
  if (variants.length === 1) {
    return { variant: variants[0] };
  }
  const defaultVar = variants.find((v) => v.is_default) || variants[0];
  return { variant: defaultVar };
}

function slugifyEn(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return base || `product-${Date.now()}`;
}

/**
 * Executes a non-destructive catalog/inventory command on behalf of the Owner.
 * Delete operations are strictly forbidden and rejected.
 */
export async function executeOwnerCatalogCommand(rawAction: unknown): Promise<OwnerCommandResult> {
  if (!rawAction || typeof rawAction !== 'object') {
    return { ok: false, executed: false, message: 'صيغة الأمر غير صالحة.' };
  }

  const action = rawAction as Record<string, unknown>;
  const type = String(action.type || '').trim().toLowerCase();

  if (
    type.includes('delete') ||
    type.includes('remove') ||
    type.includes('drop') ||
    type.includes('clear') ||
    type.includes('truncate')
  ) {
    return {
      ok: false,
      executed: false,
      message:
        '⛔ صلاحية الحذف معطلة تماماً عن البوت للأمان. يمكنك فقط تعديل الأسعار والمخزون والبيانات أو إخفاء المنتج مؤقتاً.',
    };
  }

  const catalog = getServerCatalog();

  if (type === 'update_stock') {
    const cmd = action as Extract<OwnerBotCommand, { type: 'update_stock' }>;
    const match = findMatchingProduct(catalog, String(cmd.productQuery || ''));
    if (!match.product) return { ok: false, executed: false, message: match.error! };

    const vMatch = resolveTargetVariant(
      match.product,
      cmd.sizeMl !== undefined ? Number(cmd.sizeMl) : undefined
    );
    if (!vMatch.variant) return { ok: false, executed: false, message: vMatch.error! };

    const qty = Math.round(Number(cmd.quantity));
    if (!Number.isFinite(qty) || qty < 0) {
      return { ok: false, executed: false, message: 'الكمية يجب أن تكون رقماً صحيحاً غير سالب.' };
    }

    const oldStock = Math.max(0, Number(vMatch.variant.stock ?? 0));
    const mode = cmd.mode === 'add' || cmd.mode === 'subtract' ? cmd.mode : 'set';
    const newStock =
      mode === 'add'
        ? oldStock + qty
        : mode === 'subtract'
        ? Math.max(0, oldStock - qty)
        : Math.max(0, qty);

    const updated: PerfumeData = {
      ...match.product,
      variants: match.product.variants.map((v) =>
        v.id === vMatch.variant!.id ? { ...v, stock: newStock } : v
      ),
    };
    saveServerProduct(updated);

    logSecurityEvent({
      severity: 'info',
      event: 'OWNER_BOT_CATALOG_EDIT',
      ip: 'owner-bot',
      path: 'ownerBotActions:update_stock',
      details: `${updated.slug} (${vMatch.variant.size_ml}ml) stock: ${oldStock} -> ${newStock}`,
    });
    recordSentinelHealAction({
      layer: 'backend',
      action: 'owner_bot_stock_update',
      target: `${updated.slug}:${vMatch.variant.size_ml}ml`,
      outcome: 'success',
      reason: `Owner command updated stock ${oldStock} -> ${newStock}`,
    });

    if (newStock <= LOW_STOCK_THRESHOLD) {
      void notifyOwnerLowStockIfNeeded([{ product_id: updated.id, product_slug: updated.slug }]);
    }

    return {
      ok: true,
      executed: true,
      updatedSlug: updated.slug,
      message: `✅ تم تحديث مخزون "${updated.name_ar}" (${vMatch.variant.size_ml}ml) من ${oldStock} إلى ${newStock} قطعة.`,
    };
  }

  if (type === 'update_price') {
    const cmd = action as Extract<OwnerBotCommand, { type: 'update_price' }>;
    const match = findMatchingProduct(catalog, String(cmd.productQuery || ''));
    if (!match.product) return { ok: false, executed: false, message: match.error! };

    const vMatch = resolveTargetVariant(
      match.product,
      cmd.sizeMl !== undefined ? Number(cmd.sizeMl) : undefined
    );
    if (!vMatch.variant) return { ok: false, executed: false, message: vMatch.error! };

    const newPrice = Math.round(Number(cmd.price));
    if (!Number.isFinite(newPrice) || newPrice <= 0) {
      return { ok: false, executed: false, message: 'السعر يجب أن يكون أكبر من 0.' };
    }

    const oldPrice = vMatch.variant.price;
    const hasCompare = cmd.compareAtPrice !== undefined;
    const newCompare =
      cmd.compareAtPrice === null
        ? null
        : hasCompare && Number(cmd.compareAtPrice) > 0
        ? Math.round(Number(cmd.compareAtPrice))
        : vMatch.variant.compare_at_price;

    const updated: PerfumeData = {
      ...match.product,
      variants: match.product.variants.map((v) =>
        v.id === vMatch.variant!.id
          ? { ...v, price: newPrice, compare_at_price: newCompare }
          : v
      ),
    };
    saveServerProduct(updated);

    logSecurityEvent({
      severity: 'info',
      event: 'OWNER_BOT_CATALOG_EDIT',
      ip: 'owner-bot',
      path: 'ownerBotActions:update_price',
      details: `${updated.slug} (${vMatch.variant.size_ml}ml) price: ${oldPrice} -> ${newPrice} EGP`,
    });

    return {
      ok: true,
      executed: true,
      updatedSlug: updated.slug,
      message: `✅ تم تعديل سعر "${updated.name_ar}" (${vMatch.variant.size_ml}ml) من ${oldPrice} ج.م إلى ${newPrice} ج.م.`,
    };
  }

  if (type === 'set_visibility') {
    const cmd = action as Extract<OwnerBotCommand, { type: 'set_visibility' }>;
    const match = findMatchingProduct(catalog, String(cmd.productQuery || ''));
    if (!match.product) return { ok: false, executed: false, message: match.error! };

    const nextHidden =
      typeof cmd.isHidden === 'boolean' ? cmd.isHidden : Boolean(match.product.is_hidden);
    const nextFeatured =
      typeof cmd.featuredOnHome === 'boolean'
        ? cmd.featuredOnHome
        : match.product.featured_on_home !== false;

    const updated: PerfumeData = {
      ...match.product,
      is_hidden: nextHidden,
      featured_on_home: nextFeatured,
    };
    saveServerProduct(updated);

    logSecurityEvent({
      severity: 'info',
      event: 'OWNER_BOT_CATALOG_EDIT',
      ip: 'owner-bot',
      path: 'ownerBotActions:set_visibility',
      details: `${updated.slug} is_hidden=${nextHidden}, featured_on_home=${nextFeatured}`,
    });

    return {
      ok: true,
      executed: true,
      updatedSlug: updated.slug,
      message: `✅ تم تحديث ظهور "${updated.name_ar}": ${nextHidden ? 'مخفي من المتجر' : 'ظاهر للعملاء'} | الرئيسية: ${nextFeatured ? 'مميز' : 'عادي'}.`,
    };
  }

  if (type === 'update_product_info') {
    const cmd = action as Extract<OwnerBotCommand, { type: 'update_product_info' }>;
    const match = findMatchingProduct(catalog, String(cmd.productQuery || ''));
    if (!match.product) return { ok: false, executed: false, message: match.error! };

    const categories = getServerCategories();
    const nextCat =
      cmd.category_slug && categories.some((c) => c.slug === cmd.category_slug)
        ? cmd.category_slug
        : match.product.category_slug;

    const updated: PerfumeData = {
      ...match.product,
      name_ar: cmd.name_ar ? sanitizeText(cmd.name_ar, 120) : match.product.name_ar,
      name_en: cmd.name_en ? sanitizeText(cmd.name_en, 120) : match.product.name_en,
      tagline_ar: cmd.tagline_ar ? sanitizeText(cmd.tagline_ar, 220) : match.product.tagline_ar,
      tagline_en: cmd.tagline_en ? sanitizeText(cmd.tagline_en, 220) : match.product.tagline_en,
      story_ar: cmd.story_ar ? sanitizeText(cmd.story_ar, 1200) : match.product.story_ar,
      story_en: cmd.story_en ? sanitizeText(cmd.story_en, 1200) : match.product.story_en,
      category_slug: nextCat,
    };
    saveServerProduct(updated);

    logSecurityEvent({
      severity: 'info',
      event: 'OWNER_BOT_CATALOG_EDIT',
      ip: 'owner-bot',
      path: 'ownerBotActions:update_product_info',
      details: `Updated info for ${updated.slug}`,
    });

    return {
      ok: true,
      executed: true,
      updatedSlug: updated.slug,
      message: `✅ تم تحديث بيانات "${updated.name_ar}" بنجاح في الكتالوج.`,
    };
  }

  if (type === 'add_variant') {
    const cmd = action as Extract<OwnerBotCommand, { type: 'add_variant' }>;
    const match = findMatchingProduct(catalog, String(cmd.productQuery || ''));
    if (!match.product) return { ok: false, executed: false, message: match.error! };

    const sizeMl = Math.round(Number(cmd.size_ml));
    const price = Math.round(Number(cmd.price));
    const stock = Math.max(0, Math.round(Number(cmd.stock ?? 10)));
    if (!Number.isFinite(sizeMl) || sizeMl <= 0 || !Number.isFinite(price) || price <= 0) {
      return { ok: false, executed: false, message: 'يرجى تحديد حجم وسعر صحيحين.' };
    }
    if (match.product.variants.some((v) => v.size_ml === sizeMl)) {
      return {
        ok: false,
        executed: false,
        message: `الحجم ${sizeMl}ml موجود بالفعل في "${match.product.name_ar}". استخدم تعديل السعر أو المخزون.`,
      };
    }

    const nextVarId =
      Math.max(0, ...match.product.variants.map((v) => Number(v.id || 0))) + 1;
    const newVariant: ProductVariant = {
      id: nextVarId,
      size_ml: sizeMl,
      price,
      compare_at_price:
        cmd.compare_at_price && Number(cmd.compare_at_price) > 0
          ? Math.round(Number(cmd.compare_at_price))
          : null,
      sku: `${match.product.slug.toUpperCase()}-${sizeMl}`,
      stock,
      is_default: false,
    };

    const updated: PerfumeData = {
      ...match.product,
      variants: [...match.product.variants, newVariant],
    };
    saveServerProduct(updated);

    logSecurityEvent({
      severity: 'info',
      event: 'OWNER_BOT_CATALOG_EDIT',
      ip: 'owner-bot',
      path: 'ownerBotActions:add_variant',
      details: `Added ${sizeMl}ml (${price} EGP, stock=${stock}) to ${updated.slug}`,
    });

    return {
      ok: true,
      executed: true,
      updatedSlug: updated.slug,
      message: `✅ تمت إضافة حجم ${sizeMl}ml لمنتج "${updated.name_ar}" بسعر ${price} ج.م ومخزون ${stock} قطعة.`,
    };
  }

  if (type === 'create_product') {
    const cmd = action as Extract<OwnerBotCommand, { type: 'create_product' }>;
    const nameAr = sanitizeText(cmd.name_ar || '', 120);
    const nameEn = sanitizeText(cmd.name_en || cmd.name_ar || '', 120);
    const price = Math.round(Number(cmd.price));
    if (!nameAr || !Number.isFinite(price) || price <= 0) {
      return { ok: false, executed: false, message: 'يرجى تحديد اسم المنتج والسعر لإضافته.' };
    }

    const categories = getServerCategories();
    const catSlug =
      cmd.category_slug && categories.some((c) => c.slug === cmd.category_slug)
        ? cmd.category_slug
        : 'parfums';
    const sizeMl = Math.max(5, Math.round(Number(cmd.size_ml || 50)));
    const stock = Math.max(0, Math.round(Number(cmd.stock ?? 10)));
    const maxId = Math.max(100, ...catalog.map((p) => Number(p.id || 0))) + 1;
    let slug = slugifyEn(nameEn);
    if (catalog.some((p) => p.slug === slug)) {
      slug = `${slug}-${maxId}`;
    }

    const template = CANONICAL_PERFUMES[0];
    const newProduct: PerfumeData = {
      ...template,
      id: maxId,
      slug,
      category_slug: catSlug,
      is_hidden: false,
      featured_on_home: false,
      name_ar: nameAr,
      name_en: nameEn,
      tagline_ar: sanitizeText(cmd.tagline_ar || 'إصدار فاخر جديد من دار لوفينوس', 200),
      tagline_en: sanitizeText(cmd.tagline_en || 'New Haute Edition by L’VENUS', 200),
      variants: [
        {
          id: maxId * 10 + 1,
          size_ml: sizeMl,
          price,
          compare_at_price: null,
          sku: `${slug.toUpperCase()}-${sizeMl}`,
          stock,
          is_default: true,
        },
      ],
    };
    saveServerProduct(newProduct);

    logSecurityEvent({
      severity: 'info',
      event: 'OWNER_BOT_CATALOG_EDIT',
      ip: 'owner-bot',
      path: 'ownerBotActions:create_product',
      details: `Created product ${slug} (${price} EGP, ${sizeMl}ml, stock=${stock})`,
    });

    return {
      ok: true,
      executed: true,
      updatedSlug: slug,
      message: `✅ تمت إضافة المنتج الجديد "${nameAr}" (${sizeMl}ml بسعر ${price} ج.م ومخزون ${stock} قطعة) إلى الكتالوج!`,
    };
  }

  if (type === 'upsert_coupon') {
    const cmd = action as Extract<OwnerBotCommand, { type: 'upsert_coupon' }>;
    const cleanCode = sanitizeText(String(cmd.code || ''), 32)
      .toUpperCase()
      .replace(/[^A-Z0-9_-]/g, '');
    if (cleanCode.length < 3) {
      return {
        ok: false,
        executed: false,
        message: 'يرجى تحديد كود خصم صالح (3 أحرف/أرقام إنجليزية على الأقل).',
      };
    }

    const existing = getServerCoupons().find((c) => c.code.toUpperCase() === cleanCode);
    const nextType: 'percent' | 'fixed' =
      cmd.discountType === 'fixed' || cmd.discountType === 'percent'
        ? cmd.discountType
        : existing?.type || 'percent';

    let nextValue =
      cmd.value !== undefined && Number.isFinite(Number(cmd.value))
        ? Math.round(Number(cmd.value))
        : existing?.value ?? 10;

    if (nextValue <= 0) {
      return { ok: false, executed: false, message: 'قيمة الخصم يجب أن تكون أكبر من 0.' };
    }
    if (nextType === 'percent' && nextValue > 90) {
      nextValue = 90;
    }

    const nextMinOrder =
      cmd.minOrder !== undefined && Number.isFinite(Number(cmd.minOrder))
        ? Math.max(0, Math.round(Number(cmd.minOrder)))
        : existing?.min_order ?? 0;

    const nextMaxUses =
      cmd.maxUses === null
        ? null
        : cmd.maxUses !== undefined && Number.isFinite(Number(cmd.maxUses))
        ? Math.max(1, Math.round(Number(cmd.maxUses)))
        : existing?.max_uses ?? null;

    const nextActive =
      typeof cmd.isActive === 'boolean' ? cmd.isActive : existing ? existing.is_active : true;

    const nextDesc =
      cmd.description !== undefined
        ? sanitizeText(cmd.description, 180)
        : existing?.description || `كود خصم ${nextType === 'percent' ? `${nextValue}%` : `${nextValue} ج.م`}`;

    saveServerCoupon({
      ...(existing ? { id: existing.id, used_count: existing.used_count } : {}),
      code: cleanCode,
      type: nextType,
      value: nextValue,
      min_order: nextMinOrder,
      max_uses: nextMaxUses,
      is_active: nextActive,
      description: nextDesc,
    });

    logSecurityEvent({
      severity: 'info',
      event: 'OWNER_BOT_COUPON_EDIT',
      ip: 'owner-bot',
      path: 'ownerBotActions:upsert_coupon',
      details: `${existing ? 'Updated' : 'Created'} coupon ${cleanCode}: ${nextType} ${nextValue}, min=${nextMinOrder}, active=${nextActive}`,
    });

    const valLabel = nextType === 'percent' ? `${nextValue}%` : `${nextValue} ج.م`;
    return {
      ok: true,
      executed: true,
      updatedSlug: cleanCode,
      message: `✅ تم ${existing ? 'تعديل' : 'إنشاء'} كود الخصم (${cleanCode}) بنجاح:\n• الخصم: ${valLabel}\n• الحد الأدنى للطلب: ${nextMinOrder} ج.م\n• الحالة: ${nextActive ? 'مفعّل ✅' : 'معطّل ⏸️'}${nextMaxUses ? `\n• الحد الأقصى للاستخدام: ${nextMaxUses}` : ''}`,
    };
  }

  if (type === 'toggle_christmas_theme') {
    const cmd = action as Extract<OwnerBotCommand, { type: 'toggle_christmas_theme' }>;
    const nextEnabled = Boolean(cmd.enabled);

    (globalThis as unknown as { __LV_CHRISTMAS_THEME__?: boolean }).__LV_CHRISTMAS_THEME__ = nextEnabled;
    const db = getSqlDb();
    if (db) {
      try {
        db.prepare('INSERT OR REPLACE INTO security_kv (key, value_json, updated_at) VALUES (?, ?, ?)').run(
          'site_christmas_theme',
          JSON.stringify({ enabled: nextEnabled }),
          new Date().toISOString()
        );
      } catch {}
    }

    logSecurityEvent({
      severity: 'info',
      event: 'OWNER_BOT_THEME_TOGGLE',
      ip: 'owner-bot',
      path: 'ownerBotActions:toggle_christmas_theme',
      details: `Christmas theme set to ${nextEnabled ? 'ENABLED' : 'DISABLED'}`,
    });

    const vercelNote =
      process.env.VERCEL && process.env.NEXT_PUBLIC_CHRISTMAS_THEME === 'true' && !nextEnabled
        ? '\n⚠️ تنبيه Vercel: المتغير NEXT_PUBLIC_CHRISTMAS_THEME=true مفعّل في إعدادات Vercel؛ لإيقافه لجميع الزوار على Vercel غيّره إلى false هناك ثم اعمل Redeploy.'
        : '';

    return {
      ok: true,
      executed: true,
      updatedSlug: 'site_christmas_theme',
      message: `🎄 تم ${nextEnabled ? 'تفعيل ثيم الكريسماس والموسيقى ✅' : 'إيقاف ثيم الكريسماس والعودة للشكل العادي ⏸️'}.${vercelNote}`,
    };
  }

  return { ok: false, executed: false, message: `الأمر "${type}" غير مدعوم.` };
}
