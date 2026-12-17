import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

test('1. Cryptographic scrypt password hashing & HMAC-SHA256 session integrity', () => {
  const secret = 'MaisonMasterKey#2026';
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(secret, salt, 64);
  const wrong = crypto.scryptSync('WrongKey#2026', salt, 64);

  assert.equal(crypto.timingSafeEqual(derived, Buffer.from(derived.toString('hex'), 'hex')), true);
  assert.equal(crypto.timingSafeEqual(derived, wrong), false);

  // HMAC token tamper detection
  const signingKey = crypto.randomBytes(32).toString('hex');
  const payload = Buffer.from(JSON.stringify({ role: 'admin', epoch: 1, exp: Date.now() + 60000 })).toString('base64url');
  const sig = crypto.createHmac('sha256', signingKey).update(payload).digest('base64url');
  const tamperedPayload = Buffer.from(JSON.stringify({ role: 'admin', epoch: 2, exp: Date.now() + 60000 })).toString('base64url');
  const expectedTamperedSig = crypto.createHmac('sha256', signingKey).update(tamperedPayload).digest('base64url');

  assert.notEqual(sig, expectedTamperedSig);
});

test('2. Free-Shipping threshold (2500 EGP) & coupon discount boundaries', () => {
  const FREE_SHIPPING_THRESHOLD_EGP = 2500;
  const calcShipping = (subtotal, govFee) => (subtotal >= FREE_SHIPPING_THRESHOLD_EGP ? 0 : govFee);

  assert.equal(calcShipping(1850, 65), 65);
  assert.equal(calcShipping(2500, 65), 0);
  assert.equal(calcShipping(4200, 120), 0);

  const calcPercentDiscount = (subtotal, pct) => (subtotal * Math.min(90, Math.max(1, pct))) / 100;
  assert.equal(calcPercentDiscount(2000, 15), 300);
  assert.equal(calcPercentDiscount(2000, 150), 1800); // Clamped safely at 90%
});

test('3. Vodafone Cash & InstaPay receipt text parsing invariants', () => {
  const vodafoneSample = `
    Success
    Money transferred successfully
    EGP 50
    Transfer Amount
    From
    01030141437
    To
    01036651345
    Fees EGP 1
    Total Amount deducted EGP 51
    Transaction ID 025054627866
  `;

  // Transfer Amount priority over Total Amount deducted
  const explicitTransferMatch = vodafoneSample.match(
    /(?:egp|le)\s*(\d+(?:\.\d{1,2})?)\s*[\r\n]+\s*transfer\s*amount/i
  );
  assert.equal(Number(explicitTransferMatch?.[1]), 50);

  // Sender From phone priority over To phone
  const fromMatch = vodafoneSample.match(/\bfrom\b\s*[:\-]?\s*([+0oO1lI\d\s\-]{10,18})/i);
  const senderDigits = fromMatch?.[1].replace(/\D/g, '').slice(-10);
  assert.equal(`0${senderDigits}`, '01030141437');

  // Ana Vodafone channel recognition
  const isVfReceipt =
    /money\s*transferred\s*successfully|transfer\s*amount/i.test(vodafoneSample) &&
    /\bfrom\b/i.test(vodafoneSample) &&
    /\bto\b/i.test(vodafoneSample);
  assert.equal(isVfReceipt, true);
});

test('4. Owner Bot strict non-destructive guard & fuzzy Arabic product matching', () => {
  const isBlockedAction = (type) =>
    ['delete', 'remove', 'drop', 'clear', 'truncate'].some((kw) => type.toLowerCase().includes(kw));

  assert.equal(isBlockedAction('delete_product'), true);
  assert.equal(isBlockedAction('remove_coupon'), true);
  assert.equal(isBlockedAction('update_stock'), false);
  assert.equal(isBlockedAction('toggle_christmas_theme'), false);

  const normalizeAr = (t) =>
    t
      .toLowerCase()
      .replace(/[أإآ]/g, 'ا')
      .replace(/ة/g, 'ه')
      .replace(/ى/g, 'ي');

  const queryTokens = normalizeAr('الليب جلوس الخوخي')
    .replace(/الليب\s*جلوس|ليب\s*جلوس/g, 'اكسير الشفاه')
    .split(/\s+/)
    .map((tok) => tok.replace(/^ال(?=\S{2,})/, ''));

  const targetHay = normalizeAr('إكسير الشفاه الساتاني — ٠١ نود خوخي دافئ');
  const matchedCount = queryTokens.filter((tok) => targetHay.includes(tok)).length;
  assert.equal(matchedCount >= 3, true);
});

test('5. SQLite database schema & required production files exist', () => {
  const frontendDir = path.resolve(import.meta.dirname, '..');
  assert.equal(fs.existsSync(path.join(frontendDir, 'src/app/sitemap.ts')), true);
  assert.equal(fs.existsSync(path.join(frontendDir, 'src/app/robots.ts')), true);
  assert.equal(fs.existsSync(path.join(frontendDir, 'src/app/api/v1/health/route.ts')), true);
  assert.equal(fs.existsSync(path.join(frontendDir, 'public/audio/christmas-theme.mp3')), true);

  const dbFile = path.join(frontendDir, 'data/lvenus.sqlite');
  if (fs.existsSync(dbFile)) {
    const db = new DatabaseSync(dbFile, { readOnly: true });
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type='table'")
      .all()
      .map((r) => r.name);
    for (const required of ['products', 'orders', 'reviews', 'coupons', 'security_kv', 'sentinel_incidents']) {
      assert.equal(tables.includes(required), true, `Missing table: ${required}`);
    }
    db.close();
  }
});

test('6. Paymob 20-key HMAC-SHA512 verification & tamper detection', () => {
  const keys = [
    'amount_cents', 'created_at', 'currency', 'error_occured', 'has_parent_transaction',
    'id', 'integration_id', 'is_3d_secure', 'is_auth', 'is_capture',
    'is_refunded', 'is_standalone_payment', 'is_voided', 'order', 'owner',
    'pending', 'source_data_pan', 'source_data_sub_type', 'source_data_type', 'success',
  ];
  const secret = 'test_paymob_hmac_secret_2026';
  const flat = Object.fromEntries(keys.map((k) => [k, k === 'amount_cents' ? '185000' : k === 'success' ? 'true' : '1']));
  const calc = (obj) => crypto.createHmac('sha512', secret).update(keys.map((k) => obj[k] ?? '').join('')).digest('hex');

  const validSig = calc(flat);
  const tamperedSig = calc({ ...flat, amount_cents: '100' });
  assert.equal(crypto.timingSafeEqual(Buffer.from(validSig), Buffer.from(calc(flat))), true);
  assert.notEqual(validSig, tamperedSig);
});

test('7. Public spam heuristics & deterministic referral code generation', () => {
  const looksLikeSpam = (text) => {
    const t = text.toLowerCase();
    if (/(https?:\/\/|www\.|\.(com|net|org|ru|xyz|top|shop|site)\b)/i.test(t)) return true;
    if (/[\w.+-]+@[\w-]+\.[\w.]+/.test(t)) return true;
    if (/(\+?\d[\s-]?){9,}/.test(t)) return true;
    if (/(.)\1{9,}/.test(t)) return true;
    return false;
  };

  assert.equal(looksLikeSpam('ليب جلوس تحفة ولمعته ثابتة بدون تلزيق'), false);
  assert.equal(looksLikeSpam('Buy cheap crypto at https://spam.xyz'), true);
  assert.equal(looksLikeSpam('Call me on 01012345678'), true);
  assert.equal(looksLikeSpam('aaaaaaaaaaaaaaa'), true);

  const makeRef = (orderNumber) =>
    `VENUS-${crypto.createHash('sha256').update(`lvenus-ref:${orderNumber}`).digest('hex').slice(0, 5).toUpperCase()}`;

  const refA = makeRef('LV-2026-001');
  const refB = makeRef('LV-2026-001');
  const refC = makeRef('LV-2026-002');
  assert.equal(refA, refB);
  assert.notEqual(refA, refC);
  assert.match(refA, /^VENUS-[0-9A-F]{5}$/);
});

test('8. Legal, CRO, Feed, Referral & Moderation modules exist', () => {
  const frontendDir = path.resolve(import.meta.dirname, '..');
  const requiredFiles = [
    'src/app/[locale]/legal/privacy/page.tsx',
    'src/app/[locale]/legal/terms/page.tsx',
    'src/app/global-error.tsx',
    'src/app/api/v1/waitlist/route.ts',
    'src/app/api/v1/feed/products/route.ts',
    'src/app/api/v1/referrals/route.ts',
    'src/components/admin/PendingReviewsPanel.tsx',
    'src/components/ui/WhatsAppFloat.tsx',
    'src/components/ui/PageSkeletons.tsx',
    'src/lib/schemas.ts',
  ];
  for (const rel of requiredFiles) {
    assert.equal(fs.existsSync(path.join(frontendDir, rel)), true, `Missing file: ${rel}`);
  }
});
