import { NextResponse } from 'next/server';
import { saveServerContact } from '@/lib/serverDb';
import { checkRateLimit, getClientIp, isIpBlocked, isValidEmail, sanitizeText } from '@/lib/security';
import { contactBodySchema, looksLikeSpam } from '@/lib/schemas';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const ip = getClientIp(request);
  if (isIpBlocked(ip)) {
    return NextResponse.json({ message: 'Access denied' }, { status: 403 });
  }

  const rl = checkRateLimit(`contact_${ip}`, 5, 15 * 60 * 1000);
  if (!rl.allowed) {
    return NextResponse.json(
      { message: `Too many messages sent. Please wait ${rl.retryAfterSeconds} seconds.` },
      { status: 429 }
    );
  }

  try {
    const raw = await request.json();
    const parsed = contactBodySchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json({ message: 'Valid name, email, and message are required' }, { status: 422 });
    }
    const name = sanitizeText(parsed.data.name, 100);
    const email = sanitizeText(parsed.data.email, 140);
    const phone = sanitizeText(parsed.data.phone, 24);
    const subject = sanitizeText(parsed.data.subject, 120);
    const message = sanitizeText(parsed.data.message, 2000);

    // Silent drop for link-stuffed bot messages
    if (/(https?:\/\/\S+.*){3,}/i.test(message) || looksLikeSpam(name)) {
      return NextResponse.json({ success: true, message: 'Your correspondence has been received.' });
    }

    if (!name || name.length < 2 || !email || !isValidEmail(email) || !message || message.length < 5) {
      return NextResponse.json({ message: 'Valid name, email, and message are required' }, { status: 422 });
    }

    saveServerContact({ name, email, phone, subject, message, ip });

    return NextResponse.json({
      success: true,
      message: 'Your correspondence has been received by the Master Alchemist.',
    });
  } catch {
    return NextResponse.json({ message: 'Internal server error' }, { status: 500 });
  }
}
