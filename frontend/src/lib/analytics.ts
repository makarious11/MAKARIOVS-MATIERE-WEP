// ============================================================
// L'VENUS — Unified Commerce Analytics & Ad Pixel Dispatcher
// Supports Meta Pixel (+ CAPI eventID deduplication), TikTok Pixel,
// Google Analytics 4 (GA4), and Microsoft Clarity.
// Zero network cost until NEXT_PUBLIC_* IDs are configured.
// ============================================================

export type CommerceEventName =
  | 'ViewContent'
  | 'AddToCart'
  | 'InitiateCheckout'
  | 'Purchase'
  | 'AddToWishlist'
  | 'Lead'
  | 'Search';

export interface CommerceEventParams {
  content_ids?: string[];
  content_name?: string;
  content_category?: string;
  value?: number;
  currency?: string;
  quantity?: number;
  order_id?: string;
  search_string?: string;
  items?: Array<{ id: string; name: string; price: number; quantity: number }>;
}

declare global {
  interface Window {
    fbq?: (...args: any[]) => void;
    ttq?: {
      page?: () => void;
      track?: (event: string, data?: Record<string, unknown>) => void;
    };
    gtag?: (...args: any[]) => void;
  }
}

export function trackCommerceEvent(
  event: CommerceEventName,
  params: CommerceEventParams = {}
): void {
  if (typeof window === 'undefined') return;

  const currency = params.currency || 'EGP';
  const value = typeof params.value === 'number' ? Math.round(params.value * 100) / 100 : undefined;

  // 1. Meta (Facebook / Instagram) Pixel with CAPI eventID deduplication
  try {
    if (typeof window.fbq === 'function') {
      const fbPayload: Record<string, unknown> = {
        content_type: 'product',
        currency,
        ...(params.content_ids ? { content_ids: params.content_ids } : {}),
        ...(params.content_name ? { content_name: params.content_name } : {}),
        ...(params.content_category ? { content_category: params.content_category } : {}),
        ...(value !== undefined ? { value } : {}),
        ...(params.quantity ? { num_items: params.quantity } : {}),
        ...(params.search_string ? { search_string: params.search_string } : {}),
      };
      if (params.order_id) {
        window.fbq('track', event, fbPayload, { eventID: params.order_id });
      } else {
        window.fbq('track', event, fbPayload);
      }
    }
  } catch {}

  // 2. TikTok Pixel
  try {
    if (window.ttq && typeof window.ttq.track === 'function') {
      const ttEventMap: Record<CommerceEventName, string> = {
        ViewContent: 'ViewContent',
        AddToCart: 'AddToCart',
        InitiateCheckout: 'InitiateCheckout',
        Purchase: 'CompletePayment',
        AddToWishlist: 'AddToWishlist',
        Lead: 'SubmitForm',
        Search: 'Search',
      };
      window.ttq.track(ttEventMap[event], {
        content_type: 'product',
        ...(params.content_ids?.[0] ? { content_id: params.content_ids[0] } : {}),
        ...(params.content_name ? { content_name: params.content_name } : {}),
        ...(value !== undefined ? { value, currency } : {}),
        ...(params.quantity ? { quantity: params.quantity } : {}),
        ...(params.search_string ? { query: params.search_string } : {}),
      });
    }
  } catch {}

  // 3. Google Analytics 4 (GA4 E-Commerce)
  try {
    if (typeof window.gtag === 'function') {
      const gaEventMap: Record<CommerceEventName, string> = {
        ViewContent: 'view_item',
        AddToCart: 'add_to_cart',
        InitiateCheckout: 'begin_checkout',
        Purchase: 'purchase',
        AddToWishlist: 'add_to_wishlist',
        Lead: 'generate_lead',
        Search: 'search',
      };
      window.gtag('event', gaEventMap[event], {
        currency,
        ...(value !== undefined ? { value } : {}),
        ...(params.order_id ? { transaction_id: params.order_id } : {}),
        ...(params.search_string ? { search_term: params.search_string } : {}),
        items:
          params.items?.map((it) => ({
            item_id: it.id,
            item_name: it.name,
            price: it.price,
            quantity: it.quantity,
          })) ||
          (params.content_ids || []).map((id) => ({
            item_id: id,
            item_name: params.content_name || id,
            price: value || 0,
            quantity: params.quantity || 1,
          })),
      });
    }
  } catch {}
}
