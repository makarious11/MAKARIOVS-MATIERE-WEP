import crypto from 'crypto';

function sha256Lower(val?: string | null): string | undefined {
  const clean = (val || '').trim().toLowerCase();
  if (!clean) return undefined;
  return crypto.createHash('sha256').update(clean).digest('hex');
}

/**
 * Server-Side Meta Conversions API (CAPI) Purchase Event Dispatcher.
 * Deduplicates seamlessly against browser Meta Pixel via `event_id: orderNumber`
 * and hashes all PII with SHA-256 per Meta privacy specifications.
 */
export async function dispatchMetaCapiPurchase(params: {
  orderNumber: string;
  totalEgp: number;
  phone: string;
  email?: string | null;
  city?: string | null;
  ip: string;
  userAgent?: string | null;
  sourceUrl?: string;
  contentIds: string[];
}): Promise<void> {
  const pixelId = process.env.NEXT_PUBLIC_META_PIXEL_ID?.trim();
  const accessToken = process.env.META_CAPI_ACCESS_TOKEN?.trim();
  if (!pixelId || !accessToken) return;

  const digitsPhone = params.phone.replace(/\D/g, '');
  const e164Phone = digitsPhone.startsWith('20')
    ? digitsPhone
    : digitsPhone.startsWith('0')
    ? `20${digitsPhone.slice(1)}`
    : `20${digitsPhone}`;

  const payload = {
    data: [
      {
        event_name: 'Purchase',
        event_time: Math.floor(Date.now() / 1000),
        event_id: params.orderNumber,
        action_source: 'website',
        event_source_url: params.sourceUrl || process.env.NEXT_PUBLIC_SITE_URL || 'https://lvenus.com',
        user_data: {
          ph: [sha256Lower(e164Phone)].filter(Boolean),
          ...(params.email ? { em: [sha256Lower(params.email)] } : {}),
          ...(params.city ? { ct: [sha256Lower(params.city)] } : {}),
          country: [sha256Lower('eg')],
          client_ip_address: params.ip,
          ...(params.userAgent ? { client_user_agent: params.userAgent } : {}),
        },
        custom_data: {
          currency: 'EGP',
          value: params.totalEgp,
          content_type: 'product',
          content_ids: params.contentIds,
          order_id: params.orderNumber,
        },
      },
    ],
  };

  try {
    await fetch(
      `https://graph.facebook.com/v20.0/${encodeURIComponent(pixelId)}/events?access_token=${encodeURIComponent(accessToken)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(5000),
        body: JSON.stringify(payload),
      }
    );
  } catch {}
}
