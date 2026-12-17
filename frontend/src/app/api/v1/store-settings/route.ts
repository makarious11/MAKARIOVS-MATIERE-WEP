import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getStoreSettings, saveStoreSettings } from '@/lib/storeSettings';
import { requireAdmin, sanitizeSlug } from '@/lib/security';

export const dynamic = 'force-dynamic';

const storeSettingsSchema = z.object({
  freeShippingThresholdEgp: z.coerce.number().min(0).max(100_000).optional(),
  upsellProductSlug: z.string().trim().max(120).optional(),
  enabledPaymentMethods: z
    .object({
      cod: z.boolean().optional(),
      instapay: z.boolean().optional(),
      vodafone_cash: z.boolean().optional(),
      card: z.boolean().optional(),
    })
    .optional(),
});

export async function GET() {
  return NextResponse.json({
    success: true,
    data: getStoreSettings(),
  });
}

export async function POST(request: Request) {
  const denied = requireAdmin(request, 'Update Storefront Settings');
  if (denied) return denied;

  try {
    const body = await request.json();
    const parsed = storeSettingsSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ message: 'Invalid store settings payload' }, { status: 422 });
    }

    const rawUpsell = parsed.data.upsellProductSlug;
    const cleanUpsell =
      rawUpsell === 'auto' || rawUpsell === 'none'
        ? rawUpsell
        : rawUpsell
        ? sanitizeSlug(rawUpsell) || 'auto'
        : undefined;

    const saved = saveStoreSettings({
      freeShippingThresholdEgp: parsed.data.freeShippingThresholdEgp,
      upsellProductSlug: cleanUpsell,
      enabledPaymentMethods: parsed.data.enabledPaymentMethods as any,
    });

    return NextResponse.json({
      success: true,
      data: saved,
    });
  } catch {
    return NextResponse.json({ message: 'Failed to save store settings' }, { status: 500 });
  }
}
