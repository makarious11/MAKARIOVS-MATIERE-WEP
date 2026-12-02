// ============================================================
// L'VENUS — Bank-Grade Financial Vault & Verification Engine
// Zero-Image-Storage OCR Claim Ledger, SMS Cross-Matcher,
// Anti-Replay Guard (SHA-256), & Tamper-Evident Audit Chain
// Persisted in ACID SQLite WAL Relational Tables.
// ============================================================

import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  getEffectiveSigningSecret,
  getSecurityDataDir,
  logSecurityEvent,
  sanitizeText,
} from '@/lib/security';
import {
  decrementServerStock,
  getServerOrders,
  updateServerOrderPayment,
} from '@/lib/serverDb';
import { normalizePhone } from '@/lib/patronAuth';
import { getSqlDb, runSqlTransaction } from '@/lib/sqlDatabase';

export type PaymentChannel = 'cod' | 'instapay' | 'vodafone_cash' | 'card';

export type ClaimVerificationStatus =
  | 'pending_verification'
  | 'verified_matched'
  | 'verified_admin'
  | 'verified_gateway'
  | 'rejected';

export interface OcrExtractedPayload {
  detectedAmount: number | null;
  referenceId: string;
  senderIdentifier: string;
  recipientMatched: boolean;
  confidence: number;
  channelDetected: 'instapay' | 'vodafone_cash' | 'unknown';
  channelConfidence?: 'high' | 'medium' | 'low';
  channelEvidence?: string[];
  rawTextLength: number;
  analyzedAt: string;
}

export interface PaymentClaimRecord {
  orderNumber: string;
  method: PaymentChannel;
  expectedAmount: number;
  screenshotHash?: string;
  referenceId: string;
  senderPhone: string;
  ocr?: OcrExtractedPayload;
  verificationStatus: ClaimVerificationStatus;
  matchedSmsId?: string;
  paymobTransactionId?: string;
  rejectionReason?: string;
  stockDeducted: boolean;
  createdAt: string;
  verifiedAt?: string;
  ip: string;
}

export interface IncomingSmsRecord {
  id: string;
  smsHash: string;
  channel: 'instapay' | 'vodafone_cash' | 'unknown';
  amount: number;
  senderPhone: string;
  referenceId: string;
  maskedPreview: string;
  source: 'webhook' | 'admin_paste';
  receivedAt: string;
  status: 'unmatched' | 'matched';
  matchedOrderNumber?: string;
  matchedAt?: string;
}

export interface FinancialAuditEntry {
  seq: number;
  id: string;
  timestamp: string;
  event:
    | 'ORDER_CREATED'
    | 'CLAIM_RECORDED'
    | 'SMS_RECEIVED'
    | 'AUTO_MATCHED'
    | 'PAYMOB_INITIATED'
    | 'PAYMOB_VERIFIED'
    | 'PAYMOB_HMAC_REJECTED'
    | 'ADMIN_APPROVED'
    | 'ADMIN_REJECTED'
    | 'REPLAY_BLOCKED'
    | 'AMOUNT_MISMATCH_BLOCKED'
    | 'RECEIVER_CONFIG_UPDATED'
    | 'RECEIVER_CONFIG_TAMPERED';
  orderNumber: string;
  method: string;
  amount: number;
  actor: 'customer' | 'system' | 'sms_webhook' | 'paymob' | 'admin';
  ip: string;
  details: string;
  prevHash: string;
  entryHash: string;
}

const CLAIMS_FILE = () => path.join(getSecurityDataDir(), 'payment_claims.json');
const SMS_LEDGER_FILE = () => path.join(getSecurityDataDir(), 'payment_sms_ledger.json');
const AUDIT_FILE = () => path.join(getSecurityDataDir(), 'payment_audit.json');
const IDEMPOTENCY_FILE = () => path.join(getSecurityDataDir(), 'payment_idempotency.json');

function readJson<T>(filePath: string, fallback: T): T {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    return parsed !== null && parsed !== undefined ? parsed : fallback;
  } catch {
    return fallback;
  }
}

function writeAtomicJson<T>(filePath: string, data: T): void {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.${crypto.randomBytes(3).toString('hex')}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmpPath, filePath);
}

function getVaultSigningSecret(): string {
  return getEffectiveSigningSecret();
}

export function sha256Hex(input: string): string {
  return crypto.createHash('sha256').update(input, 'utf8').digest('hex');
}

export function toAsciiDigits(text: string): string {
  const arabicIndic = '٠١٢٣٤٥٦٧٨٩';
  const easternIndic = '۰۱۲۳۴۵۶۷۸۹';
  return (text || '')
    .split('')
    .map((ch) => {
      const i1 = arabicIndic.indexOf(ch);
      if (i1 !== -1) return String(i1);
      const i2 = easternIndic.indexOf(ch);
      if (i2 !== -1) return String(i2);
      return ch;
    })
    .join('');
}

export function normalizeTxRef(ref: string): string {
  return toAsciiDigits(ref)
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 48);
}

export function normalizeEgyptianMobileLast10(raw: string): string {
  const ascii = toAsciiDigits(raw).replace(/\D/g, '');
  if (!ascii) return '';
  if (ascii.startsWith('0020')) return ascii.slice(4);
  if (ascii.startsWith('20') && ascii.length >= 12) return ascii.slice(2);
  if (ascii.startsWith('0') && ascii.length === 11) return ascii.slice(1);
  if (ascii.length === 10 && ascii.startsWith('1')) return ascii;
  return ascii.slice(-10);
}

// ============================================================
// 1. Tamper-Evident Chained Financial Audit Ledger (ACID SQL)
// ============================================================
export function getFinancialAuditLog(): FinancialAuditEntry[] {
  const db = getSqlDb();
  if (!db) return readJson<FinancialAuditEntry[]>(AUDIT_FILE(), []);
  const rows = db
    .prepare(
      'SELECT seq, id, timestamp, event, order_number, method, amount, actor, ip, details, prev_hash, entry_hash FROM payment_audit ORDER BY seq DESC LIMIT 1000'
    )
    .all();
  return rows.map((r) => ({
    seq: Number(r.seq),
    id: String(r.id),
    timestamp: String(r.timestamp),
    event: r.event,
    orderNumber: String(r.order_number),
    method: String(r.method),
    amount: Number(r.amount),
    actor: r.actor,
    ip: String(r.ip),
    details: String(r.details),
    prevHash: String(r.prev_hash),
    entryHash: String(r.entry_hash),
  }));
}

export function appendFinancialAudit(
  entry: Omit<FinancialAuditEntry, 'seq' | 'id' | 'timestamp' | 'prevHash' | 'entryHash'>
): FinancialAuditEntry {
  const db = getSqlDb();
  const secret = getVaultSigningSecret();
  const timestamp = new Date().toISOString();
  const id = `aud_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;

  if (!db) {
    const list = readJson<FinancialAuditEntry[]>(AUDIT_FILE(), []);
    const last = list[0];
    const seq = last ? last.seq + 1 : 1;
    const prevHash = last ? last.entryHash : 'GENESIS_LVENUS_VAULT';
    const canonical = JSON.stringify({ seq, id, timestamp, ...entry, prevHash });
    const entryHash = crypto.createHmac('sha256', secret).update(canonical).digest('hex');
    const record: FinancialAuditEntry = { seq, id, timestamp, ...entry, prevHash, entryHash };
    writeAtomicJson(AUDIT_FILE(), [record, ...list].slice(0, 1000));
    return record;
  }

  let created!: FinancialAuditEntry;
  runSqlTransaction((tx) => {
    const last = tx.prepare('SELECT seq, entry_hash FROM payment_audit ORDER BY seq DESC LIMIT 1').get();
    const seq = last ? Number(last.seq) + 1 : 1;
    const prevHash = last ? String(last.entry_hash) : 'GENESIS_LVENUS_VAULT';
    const canonical = JSON.stringify({
      seq,
      id,
      timestamp,
      event: entry.event,
      orderNumber: entry.orderNumber,
      method: entry.method,
      amount: entry.amount,
      actor: entry.actor,
      ip: entry.ip,
      details: entry.details,
      prevHash,
    });
    const entryHash = crypto.createHmac('sha256', secret).update(canonical).digest('hex');

    tx.prepare(
      'INSERT INTO payment_audit (seq, id, timestamp, event, order_number, method, amount, actor, ip, details, prev_hash, entry_hash) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(
      seq,
      id,
      timestamp,
      entry.event,
      entry.orderNumber,
      entry.method,
      entry.amount,
      entry.actor,
      entry.ip,
      entry.details,
      prevHash,
      entryHash
    );

    created = { seq, id, timestamp, ...entry, prevHash, entryHash };
  });

  return created;
}

export function verifyFinancialAuditChain(): {
  valid: boolean;
  totalEntries: number;
  brokenAtSeq?: number;
} {
  const list = getFinancialAuditLog();
  if (list.length === 0) return { valid: true, totalEntries: 0 };

  const chronological = [...list].reverse();
  const secret = getVaultSigningSecret();

  for (let i = 0; i < chronological.length; i++) {
    const cur = chronological[i];
    const expectedPrev = i === 0 ? 'GENESIS_LVENUS_VAULT' : chronological[i - 1].entryHash;
    if (cur.prevHash !== expectedPrev) {
      return { valid: false, totalEntries: list.length, brokenAtSeq: cur.seq };
    }
    const canonical = JSON.stringify({
      seq: cur.seq,
      id: cur.id,
      timestamp: cur.timestamp,
      event: cur.event,
      orderNumber: cur.orderNumber,
      method: cur.method,
      amount: cur.amount,
      actor: cur.actor,
      ip: cur.ip,
      details: cur.details,
      prevHash: cur.prevHash,
    });
    const recomputed = crypto.createHmac('sha256', secret).update(canonical).digest('hex');
    if (recomputed !== cur.entryHash) {
      return { valid: false, totalEntries: list.length, brokenAtSeq: cur.seq };
    }
  }
  return { valid: true, totalEntries: list.length };
}

// ============================================================
// 2. Idempotency Guard (ACID SQL Key Lookup)
// ============================================================
export function checkIdempotencyKey(key: string | null): { exists: boolean; orderNumber?: string } {
  if (!key || key.length < 8) return { exists: false };
  const cleanKey = sanitizeText(key, 80);
  const db = getSqlDb();

  if (!db) {
    const store = readJson<Record<string, { orderNumber: string; createdAt: number }>>(IDEMPOTENCY_FILE(), {});
    const hit = store[cleanKey];
    if (hit && Date.now() - hit.createdAt < 24 * 60 * 60 * 1000) {
      return { exists: true, orderNumber: hit.orderNumber };
    }
    return { exists: false };
  }

  const row = db.prepare('SELECT order_number, created_at FROM payment_idempotency WHERE idem_key = ?').get(cleanKey);
  if (row && Date.now() - Number(row.created_at) < 24 * 60 * 60 * 1000) {
    return { exists: true, orderNumber: String(row.order_number) };
  }
  return { exists: false };
}

export function recordIdempotencyKey(key: string | null, orderNumber: string): void {
  if (!key || key.length < 8) return;
  const cleanKey = sanitizeText(key, 80);
  const now = Date.now();
  const db = getSqlDb();

  if (!db) {
    const store = readJson<Record<string, { orderNumber: string; createdAt: number }>>(IDEMPOTENCY_FILE(), {});
    const pruned: Record<string, { orderNumber: string; createdAt: number }> = {};
    for (const [k, v] of Object.entries(store)) {
      if (now - v.createdAt < 24 * 60 * 60 * 1000) pruned[k] = v;
    }
    pruned[cleanKey] = { orderNumber, createdAt: now };
    writeAtomicJson(IDEMPOTENCY_FILE(), pruned);
    return;
  }

  const cutoff = now - 24 * 60 * 60 * 1000;
  db.prepare('DELETE FROM payment_idempotency WHERE created_at < ?').run(cutoff);
  db.prepare('INSERT OR REPLACE INTO payment_idempotency (idem_key, order_number, created_at) VALUES (?, ?, ?)').run(
    cleanKey,
    orderNumber,
    now
  );
}

// ============================================================
// 3. Payment Claims & Anti-Replay Fingerprint Guards
// ============================================================
export function getPaymentClaims(): PaymentClaimRecord[] {
  const db = getSqlDb();
  if (!db) return readJson<PaymentClaimRecord[]>(CLAIMS_FILE(), []);
  const rows = db.prepare('SELECT data_json FROM payment_claims ORDER BY created_at DESC').all();
  return rows.map((r) => JSON.parse(r.data_json) as PaymentClaimRecord);
}

export function getPaymentClaimByOrder(orderNumber: string): PaymentClaimRecord | undefined {
  const clean = orderNumber.trim().toUpperCase();
  const db = getSqlDb();
  if (!db) {
    return readJson<PaymentClaimRecord[]>(CLAIMS_FILE(), []).find((c) => c.orderNumber.toUpperCase() === clean);
  }
  const row = db.prepare('SELECT data_json FROM payment_claims WHERE order_number = ?').get(clean);
  return row ? (JSON.parse(row.data_json) as PaymentClaimRecord) : undefined;
}

function upsertClaimSql(claim: PaymentClaimRecord): void {
  const db = getSqlDb();
  if (!db) {
    const current = readJson<PaymentClaimRecord[]>(CLAIMS_FILE(), []);
    writeAtomicJson(CLAIMS_FILE(), [claim, ...current.filter((c) => c.orderNumber !== claim.orderNumber)]);
    return;
  }
  db.prepare(
    'INSERT OR REPLACE INTO payment_claims (order_number, method, expected_amount, screenshot_hash, reference_id, sender_phone, verification_status, stock_deducted, created_at, data_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(
    claim.orderNumber,
    claim.method,
    claim.expectedAmount,
    claim.screenshotHash || null,
    normalizeTxRef(claim.referenceId),
    claim.senderPhone || '',
    claim.verificationStatus,
    claim.stockDeducted ? 1 : 0,
    claim.createdAt,
    JSON.stringify(claim)
  );
}

export function checkReplayViolation(params: {
  screenshotHash?: string;
  referenceId?: string;
  ip: string;
}): { blocked: boolean; reason?: string } {
  const db = getSqlDb();

  if (params.screenshotHash) {
    const cleanHash = params.screenshotHash.trim().toLowerCase();
    if (!/^[a-f0-9]{64}$/.test(cleanHash)) {
      return { blocked: true, reason: 'Invalid receipt cryptographic fingerprint format' };
    }

    let duplicateImg: PaymentClaimRecord | undefined;
    if (db) {
      const row = db
        .prepare("SELECT data_json FROM payment_claims WHERE screenshot_hash = ? AND verification_status != 'rejected' LIMIT 1")
        .get(cleanHash);
      if (row) duplicateImg = JSON.parse(row.data_json);
    } else {
      duplicateImg = getPaymentClaims().find(
        (c) => c.verificationStatus !== 'rejected' && c.screenshotHash === cleanHash
      );
    }

    if (duplicateImg) {
      logSecurityEvent({
        severity: 'critical',
        event: 'RECEIPT_SCREENSHOT_REPLAY',
        ip: params.ip,
        path: 'POST /api/v1/orders',
        details: `Duplicate transfer screenshot fingerprint reused (previously used in ${duplicateImg.orderNumber})`,
      });
      appendFinancialAudit({
        event: 'REPLAY_BLOCKED',
        orderNumber: duplicateImg.orderNumber,
        method: duplicateImg.method,
        amount: duplicateImg.expectedAmount,
        actor: 'system',
        ip: params.ip,
        details: 'Blocked duplicate screenshot SHA-256 reuse attempt',
      });
      return {
        blocked: true,
        reason: 'This transfer screenshot was already used for another order. Duplicate receipts are prohibited.',
      };
    }
  }

  if (params.referenceId) {
    const normRef = normalizeTxRef(params.referenceId);
    if (normRef.length >= 4) {
      let duplicateRef: PaymentClaimRecord | undefined;
      if (db) {
        const row = db
          .prepare("SELECT data_json FROM payment_claims WHERE reference_id = ? AND verification_status != 'rejected' LIMIT 1")
          .get(normRef);
        if (row) duplicateRef = JSON.parse(row.data_json);
      } else {
        duplicateRef = getPaymentClaims().find(
          (c) => c.verificationStatus !== 'rejected' && normalizeTxRef(c.referenceId) === normRef
        );
      }

      if (duplicateRef) {
        logSecurityEvent({
          severity: 'critical',
          event: 'TX_REFERENCE_REPLAY',
          ip: params.ip,
          path: 'POST /api/v1/orders',
          details: `Duplicate transaction reference "${normRef}" attempted (already bound to ${duplicateRef.orderNumber})`,
        });
        appendFinancialAudit({
          event: 'REPLAY_BLOCKED',
          orderNumber: duplicateRef.orderNumber,
          method: duplicateRef.method,
          amount: duplicateRef.expectedAmount,
          actor: 'system',
          ip: params.ip,
          details: `Blocked duplicate transaction reference ${normRef}`,
        });
        return {
          blocked: true,
          reason: 'This transaction reference number has already been claimed on an existing order.',
        };
      }
    }
  }

  return { blocked: false };
}

// ============================================================
// 4. Egyptian Vodafone Cash & InstaPay SMS Parser
// ============================================================
export function parseEgyptianTransferSms(rawSms: string): {
  channel: 'instapay' | 'vodafone_cash' | 'unknown';
  amount: number | null;
  senderPhone: string;
  referenceId: string;
} {
  const ascii = toAsciiDigits(rawSms);
  const lower = ascii.toLowerCase();

  let channel: 'instapay' | 'vodafone_cash' | 'unknown' = 'unknown';
  if (/instapay|انستاباي|انستا\s*باي|ipn/i.test(lower)) {
    channel = 'instapay';
  } else if (/vodafone|vf-cash|vf cash|فودافون|محفظه|محفظة|كاش|etisalat|orange|we\s*pay/i.test(lower)) {
    channel = 'vodafone_cash';
  }

  let amount: number | null = null;
  const amountPatterns = [
    /(?:مبلغ|قيمة|بمبلغ|تحويل|استلام|received|amount|egp|جنيه|ج\.م|جم)\s*[:\-]?\s*(\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)/i,
    /(\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)\s*(?:egp|جنيه|ج\.م|جم|le\b)/i,
  ];
  for (const rx of amountPatterns) {
    const m = ascii.match(rx);
    if (m && m[1]) {
      const val = parseFloat(m[1].replace(/,/g, ''));
      if (Number.isFinite(val) && val > 0 && val < 1000000) {
        amount = Math.round(val * 100) / 100;
        break;
      }
    }
  }

  let senderPhone = '';
  const phoneMatch = ascii.match(/(?:\+?20|0)?(1[0125]\d{8})\b/);
  if (phoneMatch && phoneMatch[1]) {
    senderPhone = `0${phoneMatch[1]}`;
  }

  let referenceId = '';
  const refPatterns = [
    /(?:رقم\s*(?:العملية|العمليه|المرجعي|المرجع)|المرجع|ref(?:erence)?(?:\s*no\.?|\s*id)?|trx(?:\s*id)?|txn(?:\s*id)?|operation\s*(?:id|no)?)\s*[:\-#]?\s*([A-Za-z0-9]{4,32})/i,
  ];
  for (const rx of refPatterns) {
    const m = ascii.match(rx);
    if (m && m[1]) {
      referenceId = normalizeTxRef(m[1]);
      break;
    }
  }

  if (!referenceId) {
    const longNums = ascii.match(/\b\d{6,18}\b/g) || [];
    for (const tok of longNums) {
      if (!senderPhone.includes(tok) && tok !== '201210593766' && tok !== '01210593766') {
        referenceId = tok;
        break;
      }
    }
  }

  return { channel, amount, senderPhone, referenceId };
}

export function getSmsLedger(): IncomingSmsRecord[] {
  const db = getSqlDb();
  if (!db) return readJson<IncomingSmsRecord[]>(SMS_LEDGER_FILE(), []);
  const rows = db.prepare('SELECT data_json FROM payment_sms_ledger ORDER BY received_at DESC LIMIT 500').all();
  return rows.map((r) => JSON.parse(r.data_json) as IncomingSmsRecord);
}

function upsertSmsSql(sms: IncomingSmsRecord): void {
  const db = getSqlDb();
  if (!db) {
    const ledger = readJson<IncomingSmsRecord[]>(SMS_LEDGER_FILE(), []);
    writeAtomicJson(SMS_LEDGER_FILE(), [sms, ...ledger.filter((s) => s.id !== sms.id)].slice(0, 500));
    return;
  }
  db.prepare(
    'INSERT OR REPLACE INTO payment_sms_ledger (id, sms_hash, channel, amount, sender_phone, reference_id, status, matched_order_number, received_at, data_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(
    sms.id,
    sms.smsHash,
    sms.channel,
    sms.amount,
    sms.senderPhone,
    sms.referenceId,
    sms.status,
    sms.matchedOrderNumber || null,
    sms.receivedAt,
    JSON.stringify(sms)
  );
}

function maskSensitiveSmsText(raw: string): string {
  const clean = sanitizeText(raw, 280);
  return clean.slice(0, 140) + (clean.length > 140 ? '…' : '');
}

function isStrongClaimSmsMatch(claim: PaymentClaimRecord, sms: IncomingSmsRecord): boolean {
  if (claim.verificationStatus !== 'pending_verification') return false;
  if (sms.status !== 'unmatched') return false;
  if (claim.method !== 'instapay' && claim.method !== 'vodafone_cash') return false;
  if (
    claim.ocr?.channelDetected &&
    claim.ocr.channelDetected !== 'unknown' &&
    claim.ocr.channelDetected !== claim.method
  ) {
    return false;
  }

  if (sms.channel !== 'unknown' && sms.channel !== claim.method) return false;
  if (!Number.isFinite(sms.amount) || sms.amount <= 0) return false;
  if (Math.abs(sms.amount - claim.expectedAmount) > 1) return false;

  if (claim.ocr?.detectedAmount && Math.abs(claim.ocr.detectedAmount - claim.expectedAmount) > 1) {
    return false;
  }

  const claimRef = normalizeTxRef(claim.referenceId || claim.ocr?.referenceId || '');
  const smsRef = normalizeTxRef(sms.referenceId);
  const refMatched = Boolean(claimRef.length >= 4 && smsRef.length >= 4 && claimRef === smsRef);

  const claimPhone = normalizeEgyptianMobileLast10(claim.senderPhone || claim.ocr?.senderIdentifier || '');
  const smsPhone = normalizeEgyptianMobileLast10(sms.senderPhone);
  const phoneMatched = Boolean(claimPhone.length === 10 && smsPhone.length === 10 && claimPhone === smsPhone);

  return refMatched || phoneMatched;
}

function finalizeMatchedOrder(
  claim: PaymentClaimRecord,
  statusType: 'verified_matched' | 'verified_admin' | 'verified_gateway',
  actor: 'system' | 'sms_webhook' | 'paymob' | 'admin',
  ip: string,
  details: string,
  smsId?: string,
  paymobTxId?: string
): PaymentClaimRecord {
  const now = new Date().toISOString();
  const nextClaim: PaymentClaimRecord = {
    ...claim,
    verificationStatus: statusType,
    matchedSmsId: smsId || claim.matchedSmsId,
    paymobTransactionId: paymobTxId || claim.paymobTransactionId,
    verifiedAt: now,
  };

  if (!nextClaim.stockDeducted) {
    const orders = getServerOrders();
    const order = orders.find((o) => o.id === claim.orderNumber);
    if (order?.items_detail && order.items_detail.length > 0) {
      decrementServerStock(
        order.items_detail.map((it) => ({
          product_id: Number(it.product_id || 0),
          product_slug: String(it.product_slug || ''),
          variant_id: Number((it as any).variant_id || 0),
          quantity: Number(it.quantity || 1),
        }))
      );
      void import('@/lib/ownerBotActions')
        .then((m) =>
          m.notifyOwnerLowStockIfNeeded(
            order.items_detail!.map((it) => ({
              product_id: Number(it.product_id || 0),
              product_slug: String(it.product_slug || ''),
            }))
          )
        )
        .catch(() => {});
    }
    nextClaim.stockDeducted = true;
  }

  upsertClaimSql(nextClaim);

  updateServerOrderPayment(claim.orderNumber, {
    status: 'Processing',
    paymentStatus: 'paid_verified',
    paymentRef: nextClaim.referenceId || paymobTxId,
    paymentVerifiedAt: now,
  });

  appendFinancialAudit({
    event:
      statusType === 'verified_gateway'
        ? 'PAYMOB_VERIFIED'
        : statusType === 'verified_admin'
        ? 'ADMIN_APPROVED'
        : 'AUTO_MATCHED',
    orderNumber: claim.orderNumber,
    method: claim.method,
    amount: claim.expectedAmount,
    actor,
    ip,
    details,
  });

  return nextClaim;
}

export function recordIncomingSms(params: {
  rawText: string;
  channelHint?: 'instapay' | 'vodafone_cash' | 'unknown';
  amountOverride?: number;
  senderPhoneOverride?: string;
  referenceOverride?: string;
  source: 'webhook' | 'admin_paste';
  ip: string;
}): {
  duplicate: boolean;
  sms: IncomingSmsRecord;
  matchedOrderNumber?: string;
} {
  const parsed = parseEgyptianTransferSms(params.rawText);
  const channel = params.channelHint && params.channelHint !== 'unknown' ? params.channelHint : parsed.channel;
  const amount =
    params.amountOverride && Number.isFinite(params.amountOverride) && params.amountOverride > 0
      ? params.amountOverride
      : parsed.amount || 0;
  const senderPhone = params.senderPhoneOverride
    ? normalizePhone(params.senderPhoneOverride)
    : parsed.senderPhone;
  const referenceId = params.referenceOverride
    ? normalizeTxRef(params.referenceOverride)
    : parsed.referenceId;

  const smsHash = sha256Hex(toAsciiDigits(params.rawText).trim().toLowerCase());
  const db = getSqlDb();

  let existing: IncomingSmsRecord | undefined;
  if (db) {
    const row = db.prepare('SELECT data_json FROM payment_sms_ledger WHERE sms_hash = ?').get(smsHash);
    if (row) existing = JSON.parse(row.data_json);
  } else {
    existing = getSmsLedger().find((s) => s.smsHash === smsHash);
  }

  if (existing) {
    return { duplicate: true, sms: existing, matchedOrderNumber: existing.matchedOrderNumber };
  }

  let newSms: IncomingSmsRecord = {
    id: `sms_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    smsHash,
    channel,
    amount,
    senderPhone,
    referenceId,
    maskedPreview: maskSensitiveSmsText(params.rawText),
    source: params.source,
    receivedAt: new Date().toISOString(),
    status: 'unmatched',
  };

  const pendingClaims = db
    ? db
        .prepare("SELECT data_json FROM payment_claims WHERE verification_status = 'pending_verification'")
        .all()
        .map((r) => JSON.parse(r.data_json) as PaymentClaimRecord)
    : getPaymentClaims();

  const matchingClaim = pendingClaims.find((c) => isStrongClaimSmsMatch(c, newSms));

  if (matchingClaim) {
    newSms = {
      ...newSms,
      status: 'matched',
      matchedOrderNumber: matchingClaim.orderNumber,
      matchedAt: new Date().toISOString(),
    };
    finalizeMatchedOrder(
      matchingClaim,
      'verified_matched',
      params.source === 'webhook' ? 'sms_webhook' : 'admin',
      params.ip,
      `Matched SMS (${newSms.id}, ${newSms.amount} EGP, ref:${newSms.referenceId || 'phone'}) with OCR claim`,
      newSms.id
    );
  } else {
    appendFinancialAudit({
      event: 'SMS_RECEIVED',
      orderNumber: '-',
      method: channel,
      amount,
      actor: params.source === 'webhook' ? 'sms_webhook' : 'admin',
      ip: params.ip,
      details: `Recorded incoming SMS (${amount} EGP, ref:${referenceId || 'none'}, sender:${senderPhone || 'none'}) — awaiting matching order`,
    });
  }

  upsertSmsSql(newSms);
  return { duplicate: false, sms: newSms, matchedOrderNumber: newSms.matchedOrderNumber };
}

export function registerPaymentClaim(params: {
  orderNumber: string;
  method: PaymentChannel;
  expectedAmount: number;
  screenshotHash?: string;
  referenceId?: string;
  senderPhone?: string;
  ocr?: OcrExtractedPayload;
  itemsForStock: Array<{ product_id: number; product_slug: string; variant_id: number; quantity: number }>;
  ip: string;
}): PaymentClaimRecord {
  const now = new Date().toISOString();
  const initialStatus: ClaimVerificationStatus =
    params.method === 'cod' ? 'verified_admin' : 'pending_verification';

  let claim: PaymentClaimRecord = {
    orderNumber: params.orderNumber,
    method: params.method,
    expectedAmount: params.expectedAmount,
    screenshotHash: params.screenshotHash?.trim().toLowerCase(),
    referenceId: normalizeTxRef(params.referenceId || params.ocr?.referenceId || ''),
    senderPhone: normalizePhone(params.senderPhone || params.ocr?.senderIdentifier || ''),
    ocr: params.ocr,
    verificationStatus: initialStatus,
    stockDeducted: false,
    createdAt: now,
    ip: params.ip,
  };

  if (params.method === 'cod') {
    decrementServerStock(params.itemsForStock);
    claim.stockDeducted = true;
    claim.verifiedAt = now;
    void import('@/lib/ownerBotActions')
      .then((m) =>
        m.notifyOwnerLowStockIfNeeded(
          params.itemsForStock.map((it) => ({
            product_id: it.product_id,
            product_slug: it.product_slug,
          }))
        )
      )
      .catch(() => {});
  }

  upsertClaimSql(claim);

  appendFinancialAudit({
    event: 'CLAIM_RECORDED',
    orderNumber: claim.orderNumber,
    method: claim.method,
    amount: claim.expectedAmount,
    actor: 'customer',
    ip: params.ip,
    details:
      claim.method === 'cod'
        ? 'COD order confirmed for dispatch'
        : `Transfer claim recorded (ref:${claim.referenceId || 'none'}, ocrAmount:${claim.ocr?.detectedAmount ?? 'n/a'}, hash:${(claim.screenshotHash || '').slice(0, 12)}...)`,
  });

  if (claim.method === 'instapay' || claim.method === 'vodafone_cash') {
    const db = getSqlDb();
    const unmatchedSms = db
      ? db
          .prepare("SELECT data_json FROM payment_sms_ledger WHERE status = 'unmatched'")
          .all()
          .map((r) => JSON.parse(r.data_json) as IncomingSmsRecord)
      : getSmsLedger();

    const matchingSms = unmatchedSms.find((s) => isStrongClaimSmsMatch(claim, s));
    if (matchingSms) {
      upsertSmsSql({
        ...matchingSms,
        status: 'matched',
        matchedOrderNumber: claim.orderNumber,
        matchedAt: now,
      });

      claim = finalizeMatchedOrder(
        claim,
        'verified_matched',
        'system',
        params.ip,
        `Instant auto-match against existing SMS (${matchingSms.id}, ${matchingSms.amount} EGP)`,
        matchingSms.id
      );
    }
  }

  return claim;
}

export function adminVerifyPaymentClaim(
  orderNumber: string,
  action: 'approve' | 'reject',
  adminIp: string,
  reason?: string
): PaymentClaimRecord | null {
  const claim = getPaymentClaimByOrder(orderNumber);
  const now = new Date().toISOString();

  if (!claim) {
    const order = getServerOrders().find((o) => o.id === orderNumber);
    if (!order) return null;
    if (action === 'approve') {
      updateServerOrderPayment(orderNumber, {
        status: 'Processing',
        paymentStatus: 'paid_verified',
        paymentVerifiedAt: now,
      });
      appendFinancialAudit({
        event: 'ADMIN_APPROVED',
        orderNumber,
        method: order.payment,
        amount: order.total,
        actor: 'admin',
        ip: adminIp,
        details: reason || 'Manually verified by Admin Director',
      });
    } else {
      updateServerOrderPayment(orderNumber, {
        status: 'Cancelled',
        paymentStatus: 'rejected',
      });
      appendFinancialAudit({
        event: 'ADMIN_REJECTED',
        orderNumber,
        method: order.payment,
        amount: order.total,
        actor: 'admin',
        ip: adminIp,
        details: reason || 'Payment claim rejected by Admin Director',
      });
    }
    return null;
  }

  if (action === 'approve') {
    return finalizeMatchedOrder(
      claim,
      'verified_admin',
      'admin',
      adminIp,
      reason || 'Manually approved by Admin after transfer verification'
    );
  } else {
    const rejected: PaymentClaimRecord = {
      ...claim,
      verificationStatus: 'rejected',
      rejectionReason: sanitizeText(reason || 'Transfer could not be verified', 200),
    };
    upsertClaimSql(rejected);
    updateServerOrderPayment(orderNumber, {
      status: 'Cancelled',
      paymentStatus: 'rejected',
    });
    appendFinancialAudit({
      event: 'ADMIN_REJECTED',
      orderNumber,
      method: claim.method,
      amount: claim.expectedAmount,
      actor: 'admin',
      ip: adminIp,
      details: rejected.rejectionReason || 'Rejected by Admin',
    });
    return rejected;
  }
}

export function markOrderPaidViaPaymob(params: {
  orderNumber: string;
  amountCents: number;
  transactionId: string;
  ip: string;
}): { ok: boolean; error?: string; claim?: PaymentClaimRecord } {
  const orders = getServerOrders();
  const order = orders.find((o) => o.id === params.orderNumber);
  if (!order) return { ok: false, error: 'Order not found' };

  const expectedCents = Math.round(order.total * 100);
  if (Math.abs(params.amountCents - expectedCents) > 100) {
    appendFinancialAudit({
      event: 'AMOUNT_MISMATCH_BLOCKED',
      orderNumber: order.id,
      method: 'card',
      amount: params.amountCents / 100,
      actor: 'paymob',
      ip: params.ip,
      details: `Paymob amount (${params.amountCents} cents) did not match server total (${expectedCents} cents)`,
    });
    return { ok: false, error: 'Amount mismatch' };
  }

  let claim = getPaymentClaimByOrder(order.id);
  if (!claim) {
    claim = {
      orderNumber: order.id,
      method: 'card',
      expectedAmount: order.total,
      referenceId: params.transactionId,
      senderPhone: order.phone,
      verificationStatus: 'pending_verification',
      stockDeducted: false,
      createdAt: new Date().toISOString(),
      ip: params.ip,
    };
    upsertClaimSql(claim);
  }

  const verified = finalizeMatchedOrder(
    claim,
    'verified_gateway',
    'paymob',
    params.ip,
    `Paymob 3DS HMAC-SHA512 verified (tx:${params.transactionId})`,
    undefined,
    params.transactionId
  );

  return { ok: true, claim: verified };
}

export interface PaymentChannelSummary {
  channel: PaymentChannel;
  labelEn: string;
  labelAr: string;
  verifiedAmount: number;
  pendingAmount: number;
  totalCount: number;
  verifiedCount: number;
  pendingCount: number;
}

export function getPaymentMethodBreakdown(): PaymentChannelSummary[] {
  const orders = getServerOrders().filter((o) => o.status !== 'Cancelled' && o.paymentStatus !== 'rejected');
  const map: Record<PaymentChannel, PaymentChannelSummary> = {
    instapay: {
      channel: 'instapay',
      labelEn: 'InstaPay Transfers',
      labelAr: 'تحويلات انستاباي',
      verifiedAmount: 0,
      pendingAmount: 0,
      totalCount: 0,
      verifiedCount: 0,
      pendingCount: 0,
    },
    vodafone_cash: {
      channel: 'vodafone_cash',
      labelEn: 'Vodafone Cash & Wallets',
      labelAr: 'فودافون كاش والمحافظ',
      verifiedAmount: 0,
      pendingAmount: 0,
      totalCount: 0,
      verifiedCount: 0,
      pendingCount: 0,
    },
    card: {
      channel: 'card',
      labelEn: 'Local Cards (Visa / Mastercard / Meeza)',
      labelAr: 'فيزا / ماستركارد / ميزة',
      verifiedAmount: 0,
      pendingAmount: 0,
      totalCount: 0,
      verifiedCount: 0,
      pendingCount: 0,
    },
    cod: {
      channel: 'cod',
      labelEn: 'Cash on Delivery (COD)',
      labelAr: 'الدفع عند الاستلام',
      verifiedAmount: 0,
      pendingAmount: 0,
      totalCount: 0,
      verifiedCount: 0,
      pendingCount: 0,
    },
  };

  for (const o of orders) {
    const raw = (o.payment || 'cod').toLowerCase();
    let key: PaymentChannel = 'cod';
    if (raw.includes('instapay')) key = 'instapay';
    else if (raw.includes('vodafone') || raw.includes('wallet') || raw.includes('cash_wallet')) key = 'vodafone_cash';
    else if (raw.includes('card') || raw.includes('paymob') || raw.includes('visa')) key = 'card';

    const bucket = map[key];
    bucket.totalCount += 1;

    const isVerified =
      key === 'cod'
        ? o.status === 'Delivered'
        : o.paymentStatus === 'paid_verified' ||
          o.status === 'Processing' ||
          o.status === 'Shipped' ||
          o.status === 'Delivered';

    if (isVerified) {
      bucket.verifiedAmount += o.total || 0;
      bucket.verifiedCount += 1;
    } else {
      bucket.pendingAmount += o.total || 0;
      bucket.pendingCount += 1;
    }
  }

  return [map.instapay, map.vodafone_cash, map.card, map.cod];
}

// ============================================================
// 5. Cryptographically Signed Merchant Receiver Configuration
//    Protects InstaPay IPA, Wallet Number & Account Holder Names
//    against DB/disk tampering with HMAC-SHA256 verification.
// ============================================================
export interface MerchantReceiverConfig {
  instapayAddress: string;
  instapayAccountName: string;
  walletNumber: string;
  walletAccountName: string;
  updatedAt: string;
  updatedByIp?: string;
  settingsSig?: string;
  integrityVerified?: boolean;
}

const RECEIVER_CONFIG_FILE = () => path.join(getSecurityDataDir(), 'merchant_receiver_config.json');

function getDefaultReceiverConfig(): Omit<MerchantReceiverConfig, 'settingsSig' | 'integrityVerified'> {
  return {
    instapayAddress: process.env.NEXT_PUBLIC_INSTAPAY_ADDRESS || 'lvenus@instapay',
    instapayAccountName: process.env.NEXT_PUBLIC_INSTAPAY_OWNER_NAME || 'Makarious — L’VENUS Maison',
    walletNumber: process.env.NEXT_PUBLIC_WALLET_NUMBER || '01210593766',
    walletAccountName: process.env.NEXT_PUBLIC_WALLET_OWNER_NAME || 'Makarious — L’VENUS Maison',
    updatedAt: new Date().toISOString(),
  };
}

function signReceiverPayload(cfg: Omit<MerchantReceiverConfig, 'settingsSig' | 'integrityVerified'>): string {
  const canonical = JSON.stringify({
    instapayAddress: cfg.instapayAddress,
    instapayAccountName: cfg.instapayAccountName,
    walletNumber: cfg.walletNumber,
    walletAccountName: cfg.walletAccountName,
    updatedAt: cfg.updatedAt,
    updatedByIp: cfg.updatedByIp || '',
  });
  return crypto.createHmac('sha256', getVaultSigningSecret()).update(canonical).digest('hex');
}

function verifyReceiverSignature(cfg: MerchantReceiverConfig): boolean {
  if (!cfg.settingsSig) return false;
  const expected = signReceiverPayload({
    instapayAddress: cfg.instapayAddress,
    instapayAccountName: cfg.instapayAccountName,
    walletNumber: cfg.walletNumber,
    walletAccountName: cfg.walletAccountName,
    updatedAt: cfg.updatedAt,
    updatedByIp: cfg.updatedByIp,
  });
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(cfg.settingsSig, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function getMerchantReceiverConfig(): MerchantReceiverConfig {
  const db = getSqlDb();
  let stored: MerchantReceiverConfig | null = null;

  if (db) {
    try {
      const row = db.prepare("SELECT value_json FROM security_kv WHERE key = 'merchant_receiver_config'").get();
      if (row?.value_json) stored = JSON.parse(row.value_json);
    } catch {}
  } else {
    stored = readJson<MerchantReceiverConfig | null>(RECEIVER_CONFIG_FILE(), null);
  }

  if (!stored) {
    const def = getDefaultReceiverConfig();
    const signed: MerchantReceiverConfig = {
      ...def,
      settingsSig: signReceiverPayload(def),
    };
    if (db) {
      try {
        db.prepare('INSERT OR REPLACE INTO security_kv (key, value_json, updated_at) VALUES (?, ?, ?)').run(
          'merchant_receiver_config',
          JSON.stringify(signed),
          signed.updatedAt
        );
      } catch {}
    } else {
      writeAtomicJson(RECEIVER_CONFIG_FILE(), signed);
    }
    return { ...signed, integrityVerified: true };
  }

  if (!verifyReceiverSignature(stored)) {
    logSecurityEvent({
      severity: 'critical',
      event: 'RECEIVER_CONFIG_TAMPERED',
      ip: '127.0.0.1',
      path: 'getMerchantReceiverConfig',
      details: 'HMAC signature mismatch on merchant payment receiver config! Failing closed to env defaults.',
    });
    const fallback = getDefaultReceiverConfig();
    return { ...fallback, integrityVerified: false };
  }

  return { ...stored, integrityVerified: true };
}

export function updateMerchantReceiverConfig(params: {
  instapayAddress: string;
  instapayAccountName: string;
  walletNumber: string;
  walletAccountName: string;
  adminIp: string;
}): MerchantReceiverConfig {
  const prev = getMerchantReceiverConfig();
  const payload: Omit<MerchantReceiverConfig, 'settingsSig' | 'integrityVerified'> = {
    instapayAddress: sanitizeText(params.instapayAddress, 100).toLowerCase(),
    instapayAccountName: sanitizeText(params.instapayAccountName, 120),
    walletNumber: toAsciiDigits(params.walletNumber).replace(/[\s-]/g, '').slice(0, 20),
    walletAccountName: sanitizeText(params.walletAccountName, 120),
    updatedAt: new Date().toISOString(),
    updatedByIp: params.adminIp,
  };

  const signed: MerchantReceiverConfig = {
    ...payload,
    settingsSig: signReceiverPayload(payload),
  };

  const db = getSqlDb();
  if (db) {
    db.prepare('INSERT OR REPLACE INTO security_kv (key, value_json, updated_at) VALUES (?, ?, ?)').run(
      'merchant_receiver_config',
      JSON.stringify(signed),
      signed.updatedAt
    );
  } else {
    writeAtomicJson(RECEIVER_CONFIG_FILE(), signed);
  }

  appendFinancialAudit({
    event: 'RECEIVER_CONFIG_UPDATED',
    orderNumber: 'CONFIG',
    method: 'admin',
    amount: 0,
    actor: 'admin',
    ip: params.adminIp,
    details: `Updated receiver accounts (IPA: ${prev.instapayAddress} -> ${signed.instapayAddress} [${signed.instapayAccountName}], Wallet: ${prev.walletNumber} -> ${signed.walletNumber} [${signed.walletAccountName}])`,
  });

  logSecurityEvent({
    severity: 'critical',
    event: 'MERCHANT_RECEIVER_UPDATED',
    ip: params.adminIp,
    path: 'POST /api/v1/payments/receiver-settings',
    details: `Admin updated official payment receiver credentials with Master Key verification`,
  });

  return { ...signed, integrityVerified: true };
}
