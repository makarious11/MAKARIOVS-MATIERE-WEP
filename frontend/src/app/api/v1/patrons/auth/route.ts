import crypto from 'crypto';
import { NextResponse } from 'next/server';
import { getServerOrders, getServerPatrons, saveServerPatron, ServerPatronRecord } from '@/lib/serverDb';
import { normalizePhone } from '@/lib/patronAuth';
import { getSqlDb } from '@/lib/sqlDatabase';
import {
  PATRON_COOKIE_NAME,
  buildSecureCookieOptions,
  checkRateLimit,
  createPatronSessionToken,
  getClientIp,
  hasOrderReceiptAccess,
  hashSecret,
  isIpBlocked,
  isValidEgyptianPhone,
  isValidEmail,
  logSecurityEvent,
  sanitizeText,
  verifyHashedSecret,
  verifyPatronFromRequest,
} from '@/lib/security';

export const dynamic = 'force-dynamic';

const MAX_PATRON_PIN_FAILURES = 5;
const PATRON_LOCKOUT_MS = 15 * 60 * 1000; // 15 minutes per account
const DUMMY_PASSWORD_HASH = hashSecret('lv_dummy_constant_time_guard_2026');

interface AccountLockRecord {
  count: number;
  lockedUntil: number;
}

const gPatronLocks = globalThis as unknown as {
  __LV_PATRON_LOCKS__?: Record<string, AccountLockRecord>;
};

function readPatronLockouts(): Record<string, AccountLockRecord> {
  const db = getSqlDb();
  if (db) {
    try {
      const row = db.prepare("SELECT value_json FROM security_kv WHERE key = 'patron_lockouts'").get();
      if (row?.value_json) {
        const parsed = JSON.parse(row.value_json);
        if (parsed && typeof parsed === 'object') {
          gPatronLocks.__LV_PATRON_LOCKS__ = parsed;
          return parsed;
        }
      }
    } catch {}
  }
  if (!gPatronLocks.__LV_PATRON_LOCKS__) gPatronLocks.__LV_PATRON_LOCKS__ = {};
  return gPatronLocks.__LV_PATRON_LOCKS__;
}

function writePatronLockouts(locks: Record<string, AccountLockRecord>): void {
  gPatronLocks.__LV_PATRON_LOCKS__ = locks;
  const db = getSqlDb();
  if (db) {
    try {
      db.prepare('INSERT OR REPLACE INTO security_kv (key, value_json, updated_at) VALUES (?, ?, ?)').run(
        'patron_lockouts',
        JSON.stringify(locks),
        new Date().toISOString()
      );
    } catch {}
  }
}

function hashAccountKey(normIdentifier: string): string {
  return crypto.createHash('sha256').update(`patron:${normIdentifier}`).digest('hex').slice(0, 24);
}

function checkPatronAccountLock(normIdentifier: string): { locked: boolean; retrySeconds: number } {
  const key = hashAccountKey(normIdentifier);
  const locks = readPatronLockouts();
  const rec = locks[key];
  if (!rec) return { locked: false, retrySeconds: 0 };
  const now = Date.now();
  if (rec.lockedUntil > now) {
    return { locked: true, retrySeconds: Math.ceil((rec.lockedUntil - now) / 1000) };
  }
  return { locked: false, retrySeconds: 0 };
}

function recordPatronAccountFailure(normIdentifier: string): { lockedNow: boolean; retrySeconds: number } {
  const key = hashAccountKey(normIdentifier);
  const locks = readPatronLockouts();
  const now = Date.now();
  const prev = locks[key];
  const nextCount = prev && prev.lockedUntil <= now ? prev.count + 1 : (prev?.count || 0) + 1;
  const lockedUntil = nextCount >= MAX_PATRON_PIN_FAILURES ? now + PATRON_LOCKOUT_MS : 0;
  locks[key] = { count: lockedUntil ? 0 : nextCount, lockedUntil };
  writePatronLockouts(locks);
  return {
    lockedNow: lockedUntil > now,
    retrySeconds: lockedUntil > now ? Math.ceil(PATRON_LOCKOUT_MS / 1000) : 0,
  };
}

function clearPatronAccountFailures(normIdentifier: string): void {
  const key = hashAccountKey(normIdentifier);
  const locks = readPatronLockouts();
  if (locks[key]) {
    delete locks[key];
    writePatronLockouts(locks);
  }
}

function stripSensitivePatronFields(p: ServerPatronRecord) {
  return {
    id: p.id,
    name: p.name,
    phone: p.phone,
    email: p.email || '',
    governorate: p.governorate || 'Cairo',
    city: p.city || '',
    address: p.address || '',
    registeredAt: p.registeredAt || '2026',
    hasPin: Boolean(p.passwordHash),
  };
}

function getOrdersForSinglePatron(patron: ServerPatronRecord) {
  const all = getServerOrders();
  const normPhone = patron.phone ? normalizePhone(patron.phone) : '';
  const cleanName = patron.name ? patron.name.trim().toLowerCase() : '';

  return all.filter((o) => {
    const orderPhone = o.phone ? normalizePhone(o.phone) : '';
    if (normPhone && orderPhone) {
      return orderPhone === normPhone;
    }
    if (!normPhone && cleanName && o.customer) {
      return o.customer.trim().toLowerCase() === cleanName;
    }
    return false;
  });
}

// GET: Returns ONLY the authenticated patron's own profile & orders (never leaks other customers!)
export async function GET(request: Request) {
  const session = verifyPatronFromRequest(request);
  if (!session.authenticated || !session.patronId) {
    return NextResponse.json({ authenticated: false, patron: null, orders: [] });
  }

  const patrons = getServerPatrons();
  const found = patrons.find(
    (p) =>
      p.id === session.patronId ||
      (session.phone && normalizePhone(p.phone) === normalizePhone(session.phone))
  );

  if (!found) {
    return NextResponse.json({ authenticated: false, patron: null, orders: [] });
  }

  return NextResponse.json({
    authenticated: true,
    patron: stripSensitivePatronFields(found),
    orders: getOrdersForSinglePatron(found),
  });
}

// POST: Secure Patron Sign In / Register / Logout with PIN protection, per-account lockout & anti-enumeration
export async function POST(request: Request) {
  const ip = getClientIp(request);

  if (isIpBlocked(ip)) {
    return NextResponse.json({ message: 'Access denied' }, { status: 403 });
  }

  const rl = checkRateLimit(`patron_auth_${ip}`, 12, 10 * 60 * 1000);
  if (!rl.allowed) {
    logSecurityEvent({
      severity: 'warning',
      event: 'PATRON_AUTH_RATE_LIMIT',
      ip,
      path: 'POST /api/v1/patrons/auth',
      details: `Patron auth rate limit reached (${rl.retryAfterSeconds}s wait)`,
    });
    return NextResponse.json(
      {
        message: `Too many requests. Please wait ${rl.retryAfterSeconds} seconds.`,
        message_ar: `محاولات كثيرة متتالية. يرجى الانتظار ${rl.retryAfterSeconds} ثانية.`,
      },
      { status: 429 }
    );
  }

  try {
    const body = await request.json();
    const action = body?.action;

    if (action === 'logout') {
      const response = NextResponse.json({ authenticated: false, patron: null, orders: [] });
      response.cookies.set(PATRON_COOKIE_NAME, '', buildSecureCookieOptions(0, 'lax'));
      return response;
    }

    if (action === 'register') {
      const name = sanitizeText(body.name, 80);
      const rawPhone = sanitizeText(body.phone, 24);
      const email = sanitizeText(body.email, 120);
      const city = sanitizeText(body.city, 80);
      const address = sanitizeText(body.address, 250);
      const pin = typeof body.pin === 'string' ? body.pin.trim() : '';

      if (!name || name.length < 2) {
        return NextResponse.json(
          { message: 'Full name is required (min 2 characters)', message_ar: 'يرجى إدخال الاسم بالكامل' },
          { status: 422 }
        );
      }

      if (!isValidEgyptianPhone(rawPhone)) {
        return NextResponse.json(
          {
            message: 'Valid Egyptian mobile number is required (e.g. 01012345678)',
            message_ar: 'يرجى إدخال رقم موبايل مصري صحيح (مثال: 01012345678)',
          },
          { status: 422 }
        );
      }

      if (email && !isValidEmail(email)) {
        return NextResponse.json(
          { message: 'Invalid email format', message_ar: 'صيغة البريد الإلكتروني غير صحيحة' },
          { status: 422 }
        );
      }

      if (pin.length < 6 || pin.length > 64) {
        return NextResponse.json(
          {
            message: 'Please choose a Security PIN / Password (at least 6 characters)',
            message_ar: 'يرجى اختيار كلمة سر / رمز أمان (6 أحرف أو أرقام على الأقل) لحماية حسابك',
          },
          { status: 422 }
        );
      }

      const normPhone = normalizePhone(rawPhone);
      const patrons = getServerPatrons();
      const existing = patrons.find((p) => normalizePhone(p.phone) === normPhone);

      if (existing && existing.passwordHash) {
        return NextResponse.json(
          {
            alreadyRegistered: true,
            message: 'Unable to complete registration with this number. If you already have an account, please sign in.',
            message_ar: 'هذا الرقم مسجل بالفعل بحساب. يرجى تسجيل الدخول بكلمة المرور.',
          },
          { status: 409 }
        );
      }

      // If guest record exists without a password yet (created during checkout), require valid order receipt cookie or fresh registration
      const orderNum = sanitizeText(body.orderNumber || '', 32).toUpperCase();
      if (existing && !existing.passwordHash && orderNum && !hasOrderReceiptAccess(request, orderNum)) {
        return NextResponse.json(
          {
            message: 'Please sign in or complete registration from the device used for checkout.',
            message_ar: 'يرجى إنشاء الحساب من نفس الجهاز الذي تم به الطلب أو تسجيل الدخول.',
          },
          { status: 403 }
        );
      }

      const newPatron: ServerPatronRecord = {
        id: existing?.id || `patron_${Date.now()}`,
        name: name || existing?.name || 'Patron',
        phone: normPhone,
        email: email || existing?.email,
        governorate: sanitizeText(body.governorate || existing?.governorate || 'Cairo', 80),
        city: city || existing?.city || 'Cairo',
        address: address || existing?.address,
        registeredAt: existing?.registeredAt || new Date().getFullYear().toString(),
        passwordHash: hashSecret(pin),
      };

      saveServerPatron(newPatron);

      const token = createPatronSessionToken(newPatron.id, newPatron.phone);
      const response = NextResponse.json({
        success: true,
        patron: stripSensitivePatronFields(newPatron),
        orders: getOrdersForSinglePatron(newPatron),
      });
      response.cookies.set(PATRON_COOKIE_NAME, token, buildSecureCookieOptions(7 * 24 * 60 * 60, 'lax'));
      return response;
    }

    if (action === 'login') {
      const identifier = sanitizeText(body.identifier, 120);
      const pin = typeof body.pin === 'string' ? body.pin.trim() : '';

      if (!identifier || identifier.length < 3) {
        return NextResponse.json(
          {
            message: 'Please enter a valid mobile number or email',
            message_ar: 'يرجى إدخال رقم الموبايل أو البريد الإلكتروني',
          },
          { status: 422 }
        );
      }

      const isPhone = /\d/.test(identifier) && !identifier.includes('@');
      const norm = isPhone ? normalizePhone(identifier) : identifier.toLowerCase();

      // Per-account brute-force lockout check (prevents distributed multi-IP PIN guessing)
      const lockStatus = checkPatronAccountLock(norm);
      if (lockStatus.locked) {
        logSecurityEvent({
          severity: 'warning',
          event: 'PATRON_ACCOUNT_LOCKED',
          ip,
          path: 'POST /api/v1/patrons/auth',
          details: `Blocked login attempt on temporarily locked patron account (${lockStatus.retrySeconds}s left)`,
        });
        return NextResponse.json(
          {
            message: `Account temporarily locked due to failed attempts. Try again in ${Math.ceil(lockStatus.retrySeconds / 60)} minutes.`,
            message_ar: `تم قفل المحاولات مؤقتاً لحماية الحساب. يرجى المحاولة بعد ${Math.ceil(lockStatus.retrySeconds / 60)} دقيقة.`,
          },
          { status: 429 }
        );
      }

      const patrons = getServerPatrons();
      const found = patrons.find((p) =>
        isPhone ? normalizePhone(p.phone) === norm : p.email?.toLowerCase() === norm
      );

      // Anti-enumeration: run constant-time scrypt verification and return unified 401 when account doesn't exist
      if (!found) {
        verifyHashedSecret(pin || 'invalid_probe', DUMMY_PASSWORD_HASH);
        recordPatronAccountFailure(norm);
        return NextResponse.json(
          {
            requiresPin: true,
            message: 'Invalid login credentials. Please check your phone/email and PIN, or register a new account.',
            message_ar: 'بيانات الدخول أو كلمة السر غير صحيحة. تأكد من البيانات أو أنشئ عضوية جديدة.',
          },
          { status: 401 }
        );
      }

      if (found.passwordHash) {
        if (!pin || !verifyHashedSecret(pin, found.passwordHash)) {
          const fail = recordPatronAccountFailure(norm);
          logSecurityEvent({
            severity: fail.lockedNow ? 'critical' : 'warning',
            event: fail.lockedNow ? 'PATRON_ACCOUNT_LOCKOUT_TRIGGERED' : 'PATRON_LOGIN_FAILED',
            ip,
            path: 'POST /api/v1/patrons/auth',
            details: `Invalid PIN for patron identifier (${isPhone ? 'phone' : 'email'})`,
          });
          return NextResponse.json(
            {
              requiresPin: true,
              message: 'Invalid login credentials. Please check your phone/email and PIN, or register a new account.',
              message_ar: 'بيانات الدخول أو كلمة السر غير صحيحة. تأكد من البيانات أو أنشئ عضوية جديدة.',
            },
            { status: 401 }
          );
        }
        clearPatronAccountFailures(norm);
      } else {
        // Legacy / guest-checkout patron without PIN yet: require verifying an existing Order Reference
        const patronOrders = getOrdersForSinglePatron(found);
        const orderRefInput = sanitizeText(body.orderRef, 30).toUpperCase();

        if (patronOrders.length === 0) {
          recordPatronAccountFailure(norm);
          return NextResponse.json(
            {
              needsActivation: true,
              message: 'Account has no verified order history for PIN activation. Please contact concierge.',
              message_ar: 'لا يمكن تفعيل الحساب بدون رقم طلب سابق موثق. يرجى التواصل مع خدمة العملاء.',
            },
            { status: 403 }
          );
        }

        const hasMatchingOrder = patronOrders.some((o) => o.id.toUpperCase() === orderRefInput);
        if (!hasMatchingOrder) {
          if (orderRefInput) recordPatronAccountFailure(norm);
          return NextResponse.json(
            {
              needsActivation: true,
              message: 'Please verify your Order Reference (e.g. LV-xxxxxxxx) and set a 6+ char Security PIN to activate access.',
              message_ar: 'لتأمين حسابك قبل الدخول، أدخل رقم أحد طلباتك السابقة (مثال: LV-xxxxxxxx) مع كلمة سر جديدة (6 خانات على الأقل).',
            },
            { status: 401 }
          );
        }

        if (!pin || pin.length < 6) {
          return NextResponse.json(
            {
              needsActivation: true,
              message: 'Please choose a Security PIN (min 6 chars) to protect your account.',
              message_ar: 'يرجى تعيين رمز أمان / كلمة سر (6 أحرف أو أرقام على الأقل) لحماية حسابك عند الدخول.',
            },
            { status: 422 }
          );
        }

        found.passwordHash = hashSecret(pin);
        saveServerPatron(found);
        clearPatronAccountFailures(norm);
      }

      const token = createPatronSessionToken(found.id, found.phone);
      const response = NextResponse.json({
        success: true,
        patron: stripSensitivePatronFields(found),
        orders: getOrdersForSinglePatron(found),
      });
      response.cookies.set(PATRON_COOKIE_NAME, token, buildSecureCookieOptions(7 * 24 * 60 * 60, 'lax'));
      return response;
    }

    return NextResponse.json({ message: 'Invalid action' }, { status: 400 });
  } catch {
    return NextResponse.json({ message: 'Authentication error' }, { status: 400 });
  }
}
