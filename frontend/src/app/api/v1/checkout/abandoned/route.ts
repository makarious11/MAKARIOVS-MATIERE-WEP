import { NextResponse } from 'next/server';
import { normalizePhone } from '@/lib/patronAuth';
import {
  AbandonedCheckoutEntry,
  readAbandonedCheckouts,
  writeAbandonedCheckouts,
} from '@/lib/abandonedCheckouts';
import {
  checkRateLimit,
  getClientIp,
  isIpBlocked,
  isValidEgyptianPhone,
  requireAdmin,
  sanitizeText,
} from '@/lib/security';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const denied = requireAdmin(request, 'View Abandoned Checkouts');
  if (denied) return denied;

  const active = readAbandonedCheckouts().filter((c) => !c.recovered);
  return NextResponse.json({
    success: true,
    count: active.length,
    data: active,
  });
}

export async function POST(request: Request) {
  const ip = getClientIp(request);
  if (isIpBlocked(ip)) {
    return NextResponse.json({ message: 'Access denied' }, { status: 403 });
  }

  const rl = checkRateLimit(`abandoned_cart_${ip}`, 20, 10 * 60 * 1000);
  if (!rl.allowed) {
    return NextResponse.json({ ok: false }, { status: 429 });
  }

  try {
    const body = await request.json().catch(() => ({}));
    const rawPhone = sanitizeText(body?.phone || '', 24);
    if (!isValidEgyptianPhone(rawPhone)) {
      return NextResponse.json({ ok: false }, { status: 422 });
    }

    const normPhone = normalizePhone(rawPhone);
    const name = sanitizeText(body?.name || '', 80) || 'Patron';
    const governorate = sanitizeText(body?.governorate || 'Cairo', 50);
    const subtotal = Math.max(0, Math.round(Number(body?.subtotal) || 0));
    const itemsSummary = sanitizeText(body?.itemsSummary || '', 240);

    if (subtotal <= 0) {
      return NextResponse.json({ ok: false }, { status: 422 });
    }

    const current = readAbandonedCheckouts().filter((c) => normalizePhone(c.phone) !== normPhone);
    const entry: AbandonedCheckoutEntry = {
      phone: normPhone,
      name,
      governorate,
      subtotal,
      itemsSummary,
      updatedAt: new Date().toISOString(),
      recovered: false,
    };

    writeAbandonedCheckouts([entry, ...current]);
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }
}
