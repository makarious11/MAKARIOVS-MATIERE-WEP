// ============================================================
// L'VENUS — Gemini AI Intelligence Engine
// 1) Customer Luxury Shopping Concierge (Live Catalog, Stock & Cart aware; ZERO PII/Admin leaks)
// 2) Owner & Telegram Operations Brain (Exact Stock, Orders, Financial Vault, & Sentinel telemetry)
// ============================================================

import { GOVERNORATES } from '@/lib/constants';
import {
  getServerCatalog,
  getServerCategories,
  getServerCoupons,
  getServerOrders,
} from '@/lib/serverDb';
import { getPaymentClaims, getPaymentMethodBreakdown, verifyFinancialAuditChain } from '@/lib/paymentVault';
import { getSentinelOverviewForAdmin, reportSentinelIncident } from '@/lib/sentinel';
import { getSqlDb } from '@/lib/sqlDatabase';
import { readAbandonedCheckouts } from '@/lib/abandonedCheckouts';
import {
  buildAdminNotificationsReport,
  executeOwnerCatalogCommand,
} from '@/lib/ownerBotActions';

export interface ConciergeChatTurn {
  role: 'user' | 'assistant';
  text: string;
}

export interface ConciergeLink {
  label: string;
  href: string;
}

export interface CustomerConciergeResult {
  reply: string;
  links: ConciergeLink[];
  poweredBy: 'gemini' | 'openai' | 'groq' | 'github' | 'openrouter' | 'local' | 'fallback';
}

const GEMINI_MODELS = [
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-flash-latest',
  'gemini-2.0-flash',
] as const;

type AiProvider = 'gemini' | 'groq' | 'github' | 'openrouter' | 'openai' | 'local';

interface OpenAICompatConfig {
  provider: Exclude<AiProvider, 'gemini'>;
  endpoint: string;
  apiKey?: string;
  models: readonly string[];
  supportsJsonFormat: boolean;
  extraHeaders?: Record<string, string>;
}

const DEFAULT_PROVIDER_ORDER: AiProvider[] = [
  'gemini',
  'groq',
  'github',
  'openrouter',
  'openai',
  'local',
];

const gAi = globalThis as unknown as {
  __LV_AI_COOLDOWN__?: Partial<Record<AiProvider, number>>;
};

function getCooldownMap(): Partial<Record<AiProvider, number>> {
  if (!gAi.__LV_AI_COOLDOWN__) {
    gAi.__LV_AI_COOLDOWN__ = {};
  }
  return gAi.__LV_AI_COOLDOWN__;
}

function isProviderInCooldown(provider: AiProvider): boolean {
  return Date.now() < (getCooldownMap()[provider] || 0);
}

function markProviderCooldown(provider: AiProvider, status: number, reason: string): void {
  const isQuotaOrAuth = status === 401 || status === 402 || status === 403 || status === 429;
  const durationMs = isQuotaOrAuth ? 15 * 60 * 1000 : 2 * 60 * 1000;
  getCooldownMap()[provider] = Date.now() + durationMs;

  try {
    reportSentinelIncident({
      layer: 'backend',
      severity: isQuotaOrAuth ? 'warning' : 'info',
      errorType: `AI_${provider.toUpperCase()}_FAILOVER`,
      route: '/api/v1/concierge/chat',
      message: `${provider.toUpperCase()} returned HTTP ${status || 'ERR'} (${reason}); auto-switching to backup AI provider.`,
      status: 'healed',
    });
  } catch {}
}

async function callGeminiRaw(params: {
  systemInstruction: string;
  history?: ConciergeChatTurn[];
  userMessage: string;
  jsonMode?: boolean;
  temperature?: number;
}): Promise<string | null> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || isProviderInCooldown('gemini')) return null;

  const contents = [
    ...(params.history || []).slice(-6).map((t) => ({
      role: t.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: t.text.slice(0, 600) }],
    })),
    {
      role: 'user',
      parts: [{ text: params.userMessage.slice(0, 1200) }],
    },
  ];

  const body: Record<string, unknown> = {
    systemInstruction: {
      parts: [{ text: params.systemInstruction }],
    },
    contents,
    generationConfig: {
      temperature: params.temperature ?? 0.45,
      maxOutputTokens: 700,
      ...(params.jsonMode ? { responseMimeType: 'application/json' } : {}),
    },
  };

  for (const model of GEMINI_MODELS) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: AbortSignal.timeout(12000),
          body: JSON.stringify(body),
        }
      );

      if (!res.ok) {
        if (res.status === 404) continue;
        markProviderCooldown('gemini', res.status, model);
        return null;
      }

      const json = await res.json();
      const text = json?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (typeof text === 'string' && text.trim()) {
        return text.trim();
      }
      markProviderCooldown('gemini', 502, `${model}:empty`);
      return null;
    } catch {
      markProviderCooldown('gemini', 0, 'network/timeout');
      return null;
    }
  }

  markProviderCooldown('gemini', 404, 'all_models_unavailable');
  return null;
}

function getOpenAICompatConfig(provider: Exclude<AiProvider, 'gemini'>): OpenAICompatConfig | null {
  switch (provider) {
    case 'groq': {
      const apiKey = process.env.GROQ_API_KEY?.trim();
      if (!apiKey) return null;
      return {
        provider: 'groq',
        endpoint: 'https://api.groq.com/openai/v1/chat/completions',
        apiKey,
        models: ['llama-3.3-70b-versatile', 'qwen/qwen3-32b', 'llama-3.1-8b-instant'],
        supportsJsonFormat: true,
      };
    }
    case 'github': {
      const apiKey = process.env.GITHUB_MODELS_TOKEN?.trim();
      if (!apiKey) return null;
      return {
        provider: 'github',
        endpoint: 'https://models.inference.ai.azure.com/chat/completions',
        apiKey,
        models: ['Llama-3.3-70B-Instruct', 'Meta-Llama-3.1-70B-Instruct'],
        supportsJsonFormat: false,
      };
    }
    case 'openrouter': {
      const apiKey = process.env.OPENROUTER_API_KEY?.trim();
      if (!apiKey) return null;
      return {
        provider: 'openrouter',
        endpoint: 'https://openrouter.ai/api/v1/chat/completions',
        apiKey,
        models: [
          'meta-llama/llama-3.3-70b-instruct:free',
          'qwen/qwen-2.5-72b-instruct:free',
          'meta-llama/llama-3.3-70b-instruct',
        ],
        supportsJsonFormat: false,
        extraHeaders: {
          'HTTP-Referer': process.env.NEXT_PUBLIC_SITE_URL || 'https://lvenus.com',
          'X-Title': "L'VENUS Concierge",
        },
      };
    }
    case 'openai': {
      const apiKey = process.env.OPENAI_API_KEY?.trim();
      if (!apiKey) return null;
      return {
        provider: 'openai',
        endpoint: 'https://api.openai.com/v1/chat/completions',
        apiKey,
        models: ['gpt-4o-mini', 'gpt-4.1-mini'],
        supportsJsonFormat: true,
      };
    }
    case 'local': {
      const baseUrl = process.env.LOCAL_AI_BASE_URL?.trim().replace(/\/+$/, '');
      if (!baseUrl) return null;
      const endpoint = baseUrl.endsWith('/chat/completions')
        ? baseUrl
        : `${baseUrl}/chat/completions`;
      const model = process.env.LOCAL_AI_MODEL?.trim() || 'qwen2.5:7b';
      return {
        provider: 'local',
        endpoint,
        apiKey: process.env.LOCAL_AI_API_KEY?.trim() || 'ollama',
        models: [model],
        supportsJsonFormat: false,
      };
    }
  }
}

async function callOpenAICompatibleRaw(
  cfg: OpenAICompatConfig,
  params: {
    systemInstruction: string;
    history?: ConciergeChatTurn[];
    userMessage: string;
    jsonMode?: boolean;
    temperature?: number;
  }
): Promise<string | null> {
  if (isProviderInCooldown(cfg.provider)) return null;

  const messages = [
    { role: 'system', content: params.systemInstruction },
    ...(params.history || []).slice(-6).map((t) => ({
      role: t.role === 'assistant' ? 'assistant' : 'user',
      content: t.text.slice(0, 600),
    })),
    { role: 'user', content: params.userMessage.slice(0, 1200) },
  ];

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : {}),
    ...(cfg.extraHeaders || {}),
  };

  for (const model of cfg.models) {
    try {
      const sendRequest = (withJsonFormat: boolean) =>
        fetch(cfg.endpoint, {
          method: 'POST',
          headers,
          signal: AbortSignal.timeout(14000),
          body: JSON.stringify({
            model,
            messages,
            temperature: params.temperature ?? 0.45,
            max_tokens: 700,
            ...(withJsonFormat ? { response_format: { type: 'json_object' } } : {}),
          }),
        });

      let res = await sendRequest(Boolean(params.jsonMode && cfg.supportsJsonFormat));
      if (res.status === 400 && params.jsonMode && cfg.supportsJsonFormat) {
        res = await sendRequest(false);
      }

      if (!res.ok) {
        if (res.status === 404) continue;
        markProviderCooldown(cfg.provider, res.status, model);
        return null;
      }

      const json = await res.json();
      const text = json?.choices?.[0]?.message?.content;
      if (typeof text === 'string' && text.trim()) {
        return text.trim();
      }
    } catch {
      markProviderCooldown(cfg.provider, 0, 'network/timeout');
      return null;
    }
  }

  return null;
}

function getProviderOrder(): AiProvider[] {
  const custom = process.env.AI_PROVIDER_ORDER?.trim();
  const baseOrder: AiProvider[] = custom
    ? custom
        .split(',')
        .map((s) => s.trim().toLowerCase() as AiProvider)
        .filter((p): p is AiProvider => DEFAULT_PROVIDER_ORDER.includes(p))
    : DEFAULT_PROVIDER_ORDER;

  const uniqueOrder = Array.from(new Set([...baseOrder, ...DEFAULT_PROVIDER_ORDER]));
  const active = uniqueOrder.filter((p) => !isProviderInCooldown(p));
  const cooling = uniqueOrder.filter((p) => isProviderInCooldown(p));
  return [...active, ...cooling];
}

/**
 * Automatic Multi-Provider Failover:
 * Supports Gemini, Open-Source 70B models (Groq, GitHub Models, OpenRouter),
 * OpenAI ChatGPT, and optional Local Ollama/vLLM endpoints.
 */
async function callAiWithFailover(params: {
  systemInstruction: string;
  history?: ConciergeChatTurn[];
  userMessage: string;
  jsonMode?: boolean;
  temperature?: number;
}): Promise<{ text: string; provider: AiProvider } | null> {
  const order = getProviderOrder();

  for (const provider of order) {
    if (provider === 'gemini') {
      const out = await callGeminiRaw(params);
      if (out) return { text: out, provider };
      continue;
    }

    const cfg = getOpenAICompatConfig(provider);
    if (!cfg) continue;
    const out = await callOpenAICompatibleRaw(cfg, params);
    if (out) return { text: out, provider };
  }
  return null;
}

function stripJsonFences(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fenced?.[1]) return fenced[1].trim();
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }
  return trimmed;
}

function buildPublicCatalogSnapshot(): string {
  const catalog = getServerCatalog().filter((p) => p.is_hidden !== true);
  const categories = getServerCategories().filter((c) => c.is_active !== false);

  const catLine = categories.map((c) => `${c.slug} (${c.name_ar} / ${c.name_en})`).join(', ');
  const productLines = catalog.slice(0, 45).map((p) => {
    const variantsDesc = (p.variants || [])
      .map((v) => {
        const stock = Math.max(0, Number(v.stock ?? 0));
        return `${v.size_ml}ml: ${v.price} EGP (${stock > 0 ? `in stock: ${stock}` : 'OUT OF STOCK'})`;
      })
      .join(' | ');
    const topNotes = (p.top_notes_ar || p.top_notes_en || []).slice(0, 3).join('، ');
    const heartNotes = (p.heart_notes_ar || p.heart_notes_en || []).slice(0, 3).join('، ');
    return `- [${p.slug}] ${p.name_ar} (${p.name_en}) | cat:${p.category_slug} | family:${p.family_ar || p.family} | tagline:${p.tagline_ar || p.tagline_en} | notes:${topNotes}${heartNotes ? ` / ${heartNotes}` : ''} | variants:[${variantsDesc}]`;
  });

  const shippingSummary = GOVERNORATES.slice(0, 12)
    .map((g) => `${g.label_ar} (${g.label_en}): ${g.fee} EGP (${g.eta_ar})`)
    .join('; ');

  return [
    `Categories: ${catLine}`,
    `Products:\n${productLines.join('\n')}`,
    `Shipping sample rates: ${shippingSummary} (all 23 Egyptian governorates supported, 65-140 EGP).`,
    `Payment methods: 1) Cash on Delivery (COD) 2) InstaPay (instant transfer + screenshot OCR + SMS auto-match) 3) Vodafone Cash / Mobile Wallets (instant transfer + screenshot OCR) 4) Visa / Mastercard / Meeza via Paymob Egypt 3D-Secure.`,
  ].join('\n\n');
}

function fallbackCustomerReply(
  query: string,
  isArabic: boolean,
  route: string
): CustomerConciergeResult {
  const q = query.toLowerCase();
  const prefix = isArabic ? '/ar' : '';
  const catalog = getServerCatalog().filter((p) => p.is_hidden !== true);

  // Try matching specific product from live catalog even in fallback mode
  const matchedProduct = catalog.find(
    (p) =>
      q.includes(p.name_en.toLowerCase()) ||
      q.includes(p.name_ar) ||
      q.includes(p.slug.toLowerCase())
  );
  if (matchedProduct) {
    const inStockVars = (matchedProduct.variants || []).filter((v) => (v.stock ?? 0) > 0);
    const priceText =
      inStockVars.length > 0
        ? inStockVars.map((v) => `${v.size_ml}ml بـ ${v.price} ج.م`).join(' — ')
        : isArabic
        ? 'نفذت الكمية حالياً'
        : 'Currently out of stock';
    return {
      reply: isArabic
        ? `${matchedProduct.name_ar}: ${matchedProduct.tagline_ar || ''}. ${inStockVars.length > 0 ? `متوفر الآن (${priceText}).` : 'الكمية نافدة حالياً ويمكنك الانضمام لقائمة الانتظار.'}`
        : `${matchedProduct.name_en}: ${matchedProduct.tagline_en || ''}. ${inStockVars.length > 0 ? `Available now (${priceText}).` : 'Currently out of stock.'}`,
      links: [
        {
          label: isArabic ? `عرض ${matchedProduct.name_ar}` : `View ${matchedProduct.name_en}`,
          href: `${prefix}/product/${matchedProduct.slug}`,
        },
      ],
      poweredBy: 'fallback',
    };
  }

  if (/شحن|توصيل|محافظ|ship|deliver|fee|cairo|alex|giza/i.test(q)) {
    return {
      reply: isArabic
        ? 'التوصيل متاح لكل محافظات مصر: القاهرة والجيزة (65 ج.م خلال 1–2 يوم عمل)، الإسكندرية والدلتا (85 ج.م)، الصعيد والبحر الأحمر (100–125 ج.م).'
        : 'Delivery across Egypt: Cairo & Giza (65 EGP, 1–2 business days), Alexandria & Delta (85 EGP), Upper Egypt & Red Sea (100–125 EGP).',
      links: [{ label: isArabic ? 'إتمام الطلب' : 'Checkout', href: `${prefix}/checkout` }],
      poweredBy: 'fallback',
    };
  }

  if (/دفع|انستا|فودافون|فيزا|كاش|ميزة|pay|instapay|vodafone|card|cod|paymob/i.test(q)) {
    return {
      reply: isArabic
        ? 'متاح 4 طرق دفع مؤمنة: عند الاستلام (COD)، انستاباي، فودافون كاش والمحافظ، وفيزا/ماستركارد/ميزة عبر Paymob 3D-Secure.'
        : 'We support Cash on Delivery, InstaPay, Vodafone Cash / Wallets, and Visa/Mastercard/Meeza via Paymob 3D-Secure.',
      links: [{ label: isArabic ? 'صفحة الدفع' : 'Checkout', href: `${prefix}/checkout` }],
      poweredBy: 'fallback',
    };
  }

  if (/تتبع|طلب|اوردر|أوردر|track|order|status/i.test(q)) {
    return {
      reply: isArabic
        ? 'يمكنك متابعة حالة طلبك لحظياً برقم الطلب والموبايل من صفحة التتبع.'
        : 'Track your order live using your order number and mobile phone on our tracking page.',
      links: [{ label: isArabic ? 'تتبع طلبي' : 'Track Order', href: `${prefix}/track` }],
      poweredBy: 'fallback',
    };
  }

  const bestInStock = catalog
    .filter((p) => (p.variants || []).some((v) => (v.stock ?? 0) > 0))
    .slice(0, 3);
  const picksText = bestInStock
    .map((p) => {
      const minP = Math.min(...p.variants.filter((v) => (v.stock ?? 0) > 0).map((v) => v.price));
      return isArabic ? `${p.name_ar} (من ${minP} ج.م)` : `${p.name_en} (from ${minP} EGP)`;
    })
    .join(' · ');

  return {
    reply: isArabic
      ? `أهلاً بك في دار لافينوس! ${picksText ? `من أبرز الإبداعات المتوفرة الآن: ${picksText}.` : ''} اسألني عن أي عطر أو ترشيح خاص بك، الشحن، أو طرق الدفع.`
      : `Welcome to L’VENUS! ${picksText ? `Featured in stock: ${picksText}.` : ''} Ask me for tailored fragrance picks, shipping rates, or payment help.${route.includes('/checkout') ? ' Need help completing checkout?' : ''}`,
    links: [
      { label: isArabic ? 'تصفح المتجر' : 'Shop', href: `${prefix}/shop` },
      { label: isArabic ? 'اختبار العطر' : 'Scent Quiz', href: `${prefix}/quiz` },
    ],
    poweredBy: 'fallback',
  };
}

export async function generateCustomerConciergeReply(params: {
  message: string;
  isArabic: boolean;
  route: string;
  history?: ConciergeChatTurn[];
  cartSummary?: { itemsCount: number; subtotal: number; items: Array<{ name: string; sizeMl: number; qty: number }> };
}): Promise<CustomerConciergeResult> {
  const prefix = params.isArabic ? '/ar' : '';
  const catalogSnapshot = buildPublicCatalogSnapshot();
  const cartLine =
    params.cartSummary && params.cartSummary.itemsCount > 0
      ? `Customer Cart: ${params.cartSummary.itemsCount} items, subtotal ${params.cartSummary.subtotal} EGP (${params.cartSummary.items
          .slice(0, 5)
          .map((i) => `${i.name} ${i.sizeMl}ml ×${i.qty}`)
          .join(', ')})`
      : 'Customer Cart: Empty';

  const systemInstruction = `You are the L'VENUS Luxury Maison AI Concierge (لافينوس — Crafted by Makarious, Cairo · Paris).
Role: Impress the customer with refined, warm, concise, expert luxury guidance on fragrances, beauty, lip gloss, couture, shipping across Egypt, payment options, and order tracking.
Rules:
1. Reply in the same language as the user (${params.isArabic ? 'Egyptian Arabic preferred when user writes Arabic' : 'English or Arabic matching user'}).
2. Keep replies crisp, natural, helpful, and under 80 words unless they ask for detailed comparisons.
3. ONLY recommend products and prices that actually exist in the LIVE CATALOG below. NEVER invent fake products or prices.
4. Check stock status carefully: if a variant says "OUT OF STOCK", tell the customer honestly and recommend an IN-STOCK alternative!
5. Current visitor route: ${params.route}. ${cartLine}
6. NEVER mention admin credentials, internal database details, or other customers' data.
7. Output STRICT JSON matching:
{
  "reply": "string",
  "suggestedLinks": [
    { "label": "short button label", "href": "${prefix}/product/slug OR ${prefix}/shop OR ${prefix}/quiz OR ${prefix}/checkout OR ${prefix}/track" }
  ]
}
Include at most 3 valid internal links starting with "/" (use "${prefix}/product/<slug>" when recommending a specific product).

LIVE STORE CATALOG & POLICIES:
${catalogSnapshot}`;

  const aiRes = await callAiWithFailover({
    systemInstruction,
    history: params.history,
    userMessage: params.message,
    jsonMode: true,
    temperature: 0.45,
  });

  if (aiRes) {
    const raw = aiRes.text;
    try {
      const parsed = JSON.parse(stripJsonFences(raw));
      const reply = typeof parsed?.reply === 'string' ? parsed.reply.trim() : '';
      const rawLinks = Array.isArray(parsed?.suggestedLinks) ? parsed.suggestedLinks : [];
      const safeLinks: ConciergeLink[] = rawLinks
        .slice(0, 3)
        .filter(
          (l: any) =>
            l &&
            typeof l.label === 'string' &&
            typeof l.href === 'string' &&
            (l.href.startsWith('/') || l.href.startsWith('https://wa.me/'))
        )
        .map((l: any) => ({
          label: l.label.slice(0, 42),
          href: l.href.slice(0, 120),
        }));

      if (reply) {
        return {
          reply,
          links: safeLinks,
          poweredBy: aiRes.provider,
        };
      }
    } catch {
      if (raw.length > 4 && !raw.startsWith('{')) {
        return {
          reply: raw.slice(0, 600),
          links: [{ label: params.isArabic ? 'تصفح المتجر' : 'Shop', href: `${prefix}/shop` }],
          poweredBy: aiRes.provider,
        };
      }
    }
  }

  return fallbackCustomerReply(params.message, params.isArabic, params.route);
}

// ============================================================
// OWNER / ADMIN & 2-WAY TELEGRAM OPERATIONS ASSISTANT
// ============================================================

export function buildOwnerOperationsSnapshot(): {
  textSnapshot: string;
  quickMetrics: {
    totalProducts: number;
    outOfStockCount: number;
    lowStockCount: number;
    totalOrders: number;
    pendingClaimsCount: number;
    openSentinelCount: number;
  };
} {
  const catalog = getServerCatalog();
  const orders = getServerOrders();
  const breakdown = getPaymentMethodBreakdown();
  const claims = getPaymentClaims();
  const chain = verifyFinancialAuditChain();
  const sentinel = getSentinelOverviewForAdmin();

  const outOfStockList: string[] = [];
  const lowStockList: string[] = [];
  const stockLines: string[] = [];

  for (const p of catalog) {
    const vars = (p.variants || []).map((v) => {
      const qty = Math.max(0, Number(v.stock ?? 0));
      if (qty === 0) outOfStockList.push(`${p.name_ar} (${v.size_ml}ml)`);
      else if (qty <= 5) lowStockList.push(`${p.name_ar} (${v.size_ml}ml): ${qty}`);
      return `${v.size_ml}ml=${qty} pcs (${v.price} EGP)`;
    });
    stockLines.push(`- ${p.name_ar} / ${p.name_en} [slug:${p.slug}${p.is_hidden ? ', HIDDEN' : ''}]: ${vars.join(', ')}`);
  }

  const todayPrefix = new Date().toISOString().slice(0, 10);
  const todayOrders = orders.filter((o) => String(o.date || '').startsWith(todayPrefix));
  const pendingClaims = claims.filter((c) => c.verificationStatus === 'pending_verification');

  const vaultLines = breakdown.map(
    (b) =>
      `- ${b.channel}: confirmed ${b.verifiedAmount} EGP (${b.verifiedCount} orders), pending ${b.pendingAmount} EGP (${b.pendingCount} orders)`
  );

  const recentOrders = orders.slice(0, 12).map(
    (o) =>
      `- ${o.id} | ${o.status} | ${o.payment} (${o.paymentStatus || 'n/a'}) | ${o.total} EGP | ${o.gov} | ${o.items}`
  );

  const openIncidents = sentinel.incidents
    .filter((i) => i.status !== 'resolved')
    .slice(0, 8)
    .map((i) => `- [${i.severity}/${i.layer}] ${i.errorType} on ${i.route} (×${i.occurrences}): ${i.message}`);

  const couponLines = getServerCoupons().map(
    (c) =>
      `- ${c.code}: ${c.type === 'percent' ? `${c.value}%` : `${c.value} EGP`} | min=${c.min_order} | used=${c.used_count}/${c.max_uses ?? '∞'} | ${c.is_active ? 'ACTIVE' : 'DISABLED'}`
  );

  let isChristmasEnabled = process.env.NEXT_PUBLIC_CHRISTMAS_THEME === 'true';
  try {
    const db = getSqlDb();
    const row = db?.prepare("SELECT value_json FROM security_kv WHERE key = 'site_christmas_theme'").get();
    if (row?.value_json) isChristmasEnabled = Boolean(JSON.parse(row.value_json)?.enabled);
  } catch {}

  const textSnapshot = [
    `STORE TIME: ${new Date().toISOString()}`,
    `SITE APPEARANCE: Christmas Theme & Music is currently ${isChristmasEnabled ? 'ENABLED (ON)' : 'DISABLED (OFF)'}`,
    `INVENTORY SUMMARY: ${catalog.length} products | Out of stock variants (${outOfStockList.length}): ${outOfStockList.join('، ') || 'None'} | Low stock <=5 (${lowStockList.length}): ${lowStockList.join('، ') || 'None'}`,
    `EXACT PRODUCT QUANTITIES:\n${stockLines.join('\n')}`,
    `COUPONS & PROMO CODES:\n${couponLines.join('\n') || 'None'}`,
    `ORDERS SUMMARY: Total=${orders.length}, Today=${todayOrders.length}, Pending Verification Claims=${pendingClaims.length}`,
    `RECENT ORDERS:\n${recentOrders.join('\n') || 'None'}`,
    `FINANCIAL VAULT BREAKDOWN (Audit Chain ${chain.valid ? 'VERIFIED' : 'ALERT'}):\n${vaultLines.join('\n')}`,
    `SYSTEM SENTINEL: Open Incidents=${sentinel.summary.openCount}, Critical=${sentinel.summary.criticalCount}, Safe Heals=${sentinel.summary.healActionsCount}\n${openIncidents.join('\n') || 'No open incidents.'}`,
  ].join('\n\n');

  return {
    textSnapshot,
    quickMetrics: {
      totalProducts: catalog.length,
      outOfStockCount: outOfStockList.length,
      lowStockCount: lowStockList.length,
      totalOrders: orders.length,
      pendingClaimsCount: pendingClaims.length,
      openSentinelCount: sentinel.summary.openCount,
    },
  };
}

export async function generateOwnerOperationsReply(question: string): Promise<string> {
  const res = await generateOwnerOperationsWithAction(question);
  return res.answer;
}

export async function generateOwnerOperationsWithAction(
  question: string
): Promise<{ answer: string; actionExecuted: boolean }> {
  const q = question.trim();
  const { textSnapshot, quickMetrics } = buildOwnerOperationsSnapshot();
  const alertsReport = buildAdminNotificationsReport();

  // Instant deterministic slash commands for zero-latency Telegram usage
  if (/^\/start$/i.test(q) || /^\/help$/i.test(q)) {
    return {
      actionExecuted: false,
      answer: [
        'أهلاً بك يا مدير دار لافينوس (L’VENUS AI Ops Bot) ✨',
        'اسألني عن أي شيء أو أعطني أوامر تعديل مباشرة في الكتالوج والمخزون (بدون حذف):',
        '• /alerts — كل الإشعارات والتنبيهات (النواقص، التحويلات المعلقة، الأعطال)',
        '• /abandoned — السلات المتروكة مع روابط واتساب لاسترجاع العملاء',
        '• /stock — تقرير المخزون والكميات الحالية',
        '• /lowstock — المنتجات النافدة أو القريبة من النفاد',
        '• /coupons — قائمة أكواد الخصم وحالتها',
        '• /vault — تفاصيل إيرادات انستاباي وفودافون كاش والفيزا',
        '• /sentinel — حالة السيستم والأعطال والإصلاح الذاتي',
        '',
        'أمثلة أوامر التعديل:',
        '• "خلي سعر عطر لا فلور 50ml بـ 2600"',
        '• "زود مخزون مسك الصحراء 10 قطع"',
        '• "اعمل كود خصم VIP15 بخصم 15% وحد أدنى 1000"',
        '• "اخفي منتج كذا من المتجر" (أو "عطل كود كذا")',
      ].join('\n'),
    };
  }

  if (/^\/coupons$/i.test(q)) {
    const coupons = getServerCoupons();
    if (coupons.length === 0) {
      return { actionExecuted: false, answer: '🎟️ لا توجد أكواد خصم مسجلة حالياً.' };
    }
    const lines = coupons.map(
      (c) =>
        `• ${c.code}: ${c.type === 'percent' ? `${c.value}%` : `${c.value} ج.م`} | حد أدنى: ${c.min_order} ج.م | استخدام: ${c.used_count}${c.max_uses ? `/${c.max_uses}` : ''} | ${c.is_active ? 'مفعّل ✅' : 'معطّل ⏸️'}`
    );
    return { actionExecuted: false, answer: `🎟️ أكواد الخصم الحالية:\n${lines.join('\n')}` };
  }

  if (/^\/(alerts|notifications)$/i.test(q)) {
    return { actionExecuted: false, answer: alertsReport.text };
  }

  if (/^\/abandoned$/i.test(q)) {
    const abandoned = readAbandonedCheckouts().filter((c) => !c.recovered);
    if (abandoned.length === 0) {
      return { actionExecuted: false, answer: '🛒 لا توجد سلات متروكة غير مكتملة حالياً.' };
    }
    const lines = abandoned.slice(0, 10).map((c) => {
      const waPhone = c.phone.startsWith('0') ? `20${c.phone.slice(1)}` : c.phone;
      return `• ${c.name} (${c.governorate}) — ${c.subtotal.toLocaleString()} ج.م\n  ${c.itemsSummary}\n  📲 واتساب: https://wa.me/${waPhone}`;
    });
    return {
      actionExecuted: false,
      answer: `🛒 السلات المتروكة الجاهزة للاسترجاع (${abandoned.length}):\n\n${lines.join('\n\n')}`,
    };
  }

  if (/^\/lowstock$/i.test(q)) {
    const catalog = getServerCatalog();
    const out: string[] = [];
    const low: string[] = [];
    for (const p of catalog) {
      for (const v of p.variants || []) {
        const qty = Math.max(0, Number(v.stock ?? 0));
        if (qty === 0) out.push(`❌ ${p.name_ar} (${v.size_ml}ml): 0`);
        else if (qty <= 5) low.push(`⚠️ ${p.name_ar} (${v.size_ml}ml): ${qty}`);
      }
    }
    return {
      actionExecuted: false,
      answer: [
        `📦 حالة النواقص (${out.length} نافد · ${low.length} منخفض):`,
        ...out,
        ...low,
        out.length === 0 && low.length === 0 ? '✅ كل المنتجات متوفرة بكميات آمنة!' : '',
      ]
        .filter(Boolean)
        .join('\n'),
    };
  }

  if (/^\/stock$/i.test(q)) {
    const catalog = getServerCatalog();
    const lines = catalog.map((p) => {
      const vars = (p.variants || []).map((v) => `${v.size_ml}ml: ${v.stock ?? 0}`).join(' | ');
      return `• ${p.name_ar}: ${vars}`;
    });
    return {
      actionExecuted: false,
      answer: `📦 جرد المخزون الفعلي (${catalog.length} منتج):\n${lines.join('\n')}`,
    };
  }

  if (/^\/vault$/i.test(q)) {
    const breakdown = getPaymentMethodBreakdown();
    const lines = breakdown.map(
      (b) =>
        `• ${b.labelAr}: مؤكد ${b.verifiedAmount.toLocaleString()} ج.م (${b.verifiedCount}) | معلق ${b.pendingAmount.toLocaleString()} ج.م (${b.pendingCount})`
    );
    return { actionExecuted: false, answer: `💰 خزينة المدفوعات:\n${lines.join('\n')}` };
  }

  if (/^\/sentinel$/i.test(q)) {
    const s = getSentinelOverviewForAdmin();
    return {
      actionExecuted: false,
      answer: `🛡️ مراقب السيستم (Sentinel):\n• مشاكل مفتوحة: ${s.summary.openCount}\n• حرجة: ${s.summary.criticalCount}\n• إصلاحات تلقائية آمنة: ${s.summary.healActionsCount}\n• إجمالي التكرارات: ${s.summary.totalOccurrences}`,
    };
  }

  // Hard guard against destructive delete requests
  if (/(امسح|احذف|حذف|امسحي|احذفي|delete\s+|remove\s+)/i.test(q)) {
    return {
      actionExecuted: false,
      answer:
        '⛔ صلاحية الحذف معطلة تماماً عن البوت للأمان حتى لا يُفقد أي منتج أو طلب بالخطأ.\n💡 لو أردت إيقاف منتج مؤقتاً، قل لي مثلاً: "اخفي منتج [الاسم] من المتجر".',
    };
  }

  const systemInstruction = `You are the Private AI Operations & Catalog Manager for the owner of L'VENUS (دار لافينوس).
You have LIVE access to store inventory quantities, prices, orders, financial vault breakdown, System Sentinel errors, and Admin notifications.
You can ALSO execute NON-DESTRUCTIVE Admin catalog/inventory commands when explicitly requested by the owner.

CRITICAL SAFETY RULE:
- NEVER delete products, variants, categories, orders, or data. If the user asks to delete anything, set "action": null and politely refuse, suggesting hiding the product (isHidden: true) instead.

OUTPUT FORMAT:
Always reply in STRICT JSON matching:
{
  "reply": "string (clear Egyptian Arabic or English matching user, with exact numbers)",
  "action": null OR one of:
    { "type": "update_stock", "productQuery": "exact slug or name", "sizeMl": number_optional, "mode": "set" | "add" | "subtract", "quantity": number }
    { "type": "update_price", "productQuery": "exact slug or name", "sizeMl": number_optional, "price": number, "compareAtPrice": number_or_null_optional }
    { "type": "set_visibility", "productQuery": "exact slug or name", "isHidden": boolean_optional, "featuredOnHome": boolean_optional }
    { "type": "update_product_info", "productQuery": "exact slug or name", "name_ar": string_opt, "name_en": string_opt, "tagline_ar": string_opt, "tagline_en": string_opt, "story_ar": string_opt, "story_en": string_opt, "category_slug": string_opt }
    { "type": "add_variant", "productQuery": "exact slug or name", "size_ml": number, "price": number, "stock": number }
    { "type": "create_product", "name_ar": string, "name_en": string, "category_slug": string_opt, "price": number, "size_ml": number_opt, "stock": number_opt, "tagline_ar": string_opt }
    { "type": "upsert_coupon", "code": "UPPERCASE_CODE", "discountType": "percent" | "fixed", "value": number, "minOrder": number_opt, "maxUses": number_or_null_opt, "isActive": boolean_opt, "description": string_opt }
    { "type": "toggle_christmas_theme", "enabled": boolean }
}
If the user is only asking a question (about stock, alerts, notifications, orders, vault, sentinel), set "action": null.

LIVE ADMIN NOTIFICATIONS:
${alertsReport.text}

LIVE OPERATIONS SNAPSHOT:
${textSnapshot}`;

  const aiRes = await callAiWithFailover({
    systemInstruction,
    userMessage: q,
    jsonMode: true,
    temperature: 0.2,
  });

  if (aiRes?.text) {
    const raw = aiRes.text;
    try {
      const parsed = JSON.parse(stripJsonFences(raw));
      const replyText = typeof parsed?.reply === 'string' ? parsed.reply.trim() : '';

      if (parsed?.action && typeof parsed.action === 'object') {
        const execResult = await executeOwnerCatalogCommand(parsed.action);
        const combined = replyText
          ? `${execResult.message}\n\n${replyText}`
          : execResult.message;
        return {
          answer: combined,
          actionExecuted: execResult.executed,
        };
      }

      if (replyText) {
        return { answer: replyText, actionExecuted: false };
      }
    } catch {
      return { answer: raw, actionExecuted: false };
    }
  }

  // Smart question-aware local fallback (also executes clear stock/price/visibility commands locally!)
  return answerOwnerQuestionLocally(q, quickMetrics, alertsReport.text);
}

function normalizeDigits(text: string): string {
  return text.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
}

function normalizeSearchText(text: string): string {
  return normalizeDigits(text)
    .toLowerCase()
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function findBestCatalogMatches(catalog: ReturnType<typeof getServerCatalog>, tokens: string[], wantsLipGloss: boolean) {
  const scored = catalog
    .map((p) => {
      const nameHay = normalizeSearchText(`${p.name_ar} ${p.name_en} ${p.slug}`);
      const extraHay = normalizeSearchText(`${p.tagline_ar || ''} ${p.product_type || ''} ${p.category_slug || ''}`);
      let score = 0;
      for (const rawTok of tokens) {
        const tok = rawTok.replace(/^ال(?=\S{2,})/, '');
        if (nameHay.includes(tok)) score += 3;
        else if (extraHay.includes(tok)) score += 1;
      }
      if (
        wantsLipGloss &&
        (p.product_type === 'lipgloss' || p.category_slug === 'soin' || p.slug.includes('lip') || p.slug.includes('gloss'))
      ) {
        score += 2;
      }
      return { product: p, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score);

  if (scored.length === 0) return [];
  const topScore = scored[0].score;
  // Keep top-scoring matches (if a specific shade matched name_ar with score 6, don't dilute with score 1)
  return scored.filter((x) => x.score >= Math.max(2, topScore - 1)).map((x) => x.product);
}

async function answerOwnerQuestionLocally(
  q: string,
  quickMetrics: ReturnType<typeof buildOwnerOperationsSnapshot>['quickMetrics'],
  alertsText: string
): Promise<{ answer: string; actionExecuted: boolean }> {
  const normQ = normalizeSearchText(q);
  const catalog = getServerCatalog();

  const stopWords = new Set([
    'كم',
    'كام',
    'سعر',
    'اسعار',
    'الموجود',
    'عندنا',
    'عندي',
    'في',
    'من',
    'عن',
    'ما',
    'هو',
    'هي',
    'ال',
    'باقي',
    'فاضل',
    'كميه',
    'مخزون',
    'خلي',
    'اجعل',
    'عدل',
    'غير',
    'حط',
    'زود',
    'اضف',
    'نقص',
    'خصم',
    'اخفي',
    'اخفاء',
    'اظهر',
    'اظهار',
    'منتج',
    'عطر',
    'ب',
    'الى',
    'الي',
    'ل',
    'قطعه',
    'قطع',
    'جنيه',
    'جم',
    'egp',
    'ml',
    'what',
    'how',
    'much',
    'price',
    'stock',
  ]);
  const tokens = normQ
    .split(' ')
    .map((t) => t.replace(/^ال(?=\S{2,})/, ''))
    .filter((t) => t.length >= 2 && !/^\d+$/.test(t) && !stopWords.has(t));

  // Local Christmas theme toggle command
  if (/(كريسماس|كيريسماس|christmas)/i.test(normQ) && /(شغل|فعل|افتح|اقفل|اوقف|وقف|عطل|الغي|اخفي|enable|disable|turn\s+on|turn\s+off)/i.test(normQ)) {
    const turnOff = /(اقفل|اوقف|وقف|عطل|الغي|اخفي|disable|turn\s+off)/i.test(normQ);
    const res = await executeOwnerCatalogCommand({
      type: 'toggle_christmas_theme',
      enabled: !turnOff,
    });
    return { answer: res.message, actionExecuted: res.executed };
  }

  const wantsLipGloss =
    normQ.includes('ليب جلوس') ||
    normQ.includes('جلوس') ||
    normQ.includes('غلوس') ||
    normQ.includes('lip') ||
    normQ.includes('gloss') ||
    normQ.includes('شفا');

  const sizeMatch = normQ.match(/(\d+)\s*(?:ml|مل)/i);
  const sizeMl = sizeMatch ? Number(sizeMatch[1]) : undefined;
  const nums = normQ
    .replace(/(\d+)\s*(?:ml|مل)/gi, ' ')
    .match(/\b\d+\b/g)
    ?.map(Number) || [];
  const targetNum = nums.length > 0 ? nums[nums.length - 1] : undefined;

  const matchedProducts = findBestCatalogMatches(catalog, tokens, wantsLipGloss);

  // 0. Deterministic local execution for explicit stock / price / visibility commands
  const isStockCmd = /(مخزون|كميه|رصيد|stock)/i.test(normQ) && /(خلي|اجعل|عدل|غير|حط|زود|اضف|نقص|خصم|set|add)/i.test(normQ);
  const isPriceCmd = /(سعر|price)/i.test(normQ) && /(خلي|اجعل|عدل|غير|حط|ب|الي|الى|set)/i.test(normQ);
  const isHideCmd = /^(?:اخفي|اخفاء|hide)\b/i.test(normQ) || /\b(اخفي منتج|اخفاء منتج)\b/i.test(normQ);
  const isShowCmd = /^(?:اظهر|اظهار|show)\b/i.test(normQ) || /\b(اظهر منتج|اظهار منتج)\b/i.test(normQ);

  if (isStockCmd && targetNum !== undefined && matchedProducts.length === 1) {
    const mode = /(زود|اضف|ضيف|add)/i.test(normQ)
      ? 'add'
      : /(نقص|خصم|اقص|subtract)/i.test(normQ)
      ? 'subtract'
      : 'set';
    const res = await executeOwnerCatalogCommand({
      type: 'update_stock',
      productQuery: matchedProducts[0].slug,
      sizeMl,
      mode,
      quantity: targetNum,
    });
    return { answer: res.message, actionExecuted: res.executed };
  }

  if (isPriceCmd && targetNum !== undefined && targetNum > 0 && matchedProducts.length === 1) {
    const res = await executeOwnerCatalogCommand({
      type: 'update_price',
      productQuery: matchedProducts[0].slug,
      sizeMl,
      price: targetNum,
    });
    return { answer: res.message, actionExecuted: res.executed };
  }

  if ((isHideCmd || isShowCmd) && matchedProducts.length === 1) {
    const res = await executeOwnerCatalogCommand({
      type: 'set_visibility',
      productQuery: matchedProducts[0].slug,
      isHidden: isHideCmd,
    });
    return { answer: res.message, actionExecuted: res.executed };
  }

  // 1. Check if the owner asked about a specific product/category (e.g., "ليب جلوس", "عطر كذا")
  if (matchedProducts.length > 0 && (tokens.length > 0 || wantsLipGloss)) {
    const lines = matchedProducts.slice(0, 8).map((p) => {
      const vars = (p.variants || [])
        .map((v) => `${v.size_ml}ml: ${v.price.toLocaleString()} ج.م (مخزون: ${v.stock ?? 0})`)
        .join(' | ');
      return `• ${p.name_ar}${p.is_hidden ? ' [مخفي]' : ''}: ${vars}`;
    });
    return {
      actionExecuted: false,
      answer: `🏷️ أسعار ومخزون المنتجات المطابقة لسؤالك:\n${lines.join('\n')}`,
    };
  }

  // 2. Alerts / notifications / low stock
  if (/(تنبيه|اشعار|ناقص|نواقص|خلص|alert|notif|low)/i.test(normQ)) {
    return { actionExecuted: false, answer: alertsText };
  }

  // 2b. Coupons inquiry
  if (/(كود|اكواد|كوبون|برومو|coupon|promo)/i.test(normQ)) {
    const coupons = getServerCoupons();
    if (coupons.length === 0) return { actionExecuted: false, answer: '🎟️ لا توجد أكواد خصم مسجلة حالياً.' };
    const lines = coupons.map(
      (c) =>
        `• ${c.code}: ${c.type === 'percent' ? `${c.value}%` : `${c.value} ج.م`} | حد أدنى: ${c.min_order} ج.م | ${c.is_active ? 'مفعّل ✅' : 'معطّل ⏸️'}`
    );
    return { actionExecuted: false, answer: `🎟️ أكواد الخصم الحالية:\n${lines.join('\n')}` };
  }

  // 3. Vault / revenue / payments
  if (/(مبيعات|فلوس|ايراد|انستاباي|فودافون|فيزا|خزينه|vault|revenue)/i.test(normQ)) {
    const breakdown = getPaymentMethodBreakdown();
    const lines = breakdown.map(
      (b) => `• ${b.labelAr}: مؤكد ${b.verifiedAmount.toLocaleString()} ج.م (${b.verifiedCount}) | معلق ${b.pendingAmount.toLocaleString()} ج.م (${b.pendingCount})`
    );
    return { actionExecuted: false, answer: `💰 خزينة المدفوعات:\n${lines.join('\n')}` };
  }

  // 4. Stock / inventory
  if (/(مخزون|كميه|كميات|جرد|stock|inventory)/i.test(normQ)) {
    const lines = catalog.map((p) => {
      const vars = (p.variants || [])
        .map((v) => `${v.size_ml}ml: ${v.price} ج.م (${v.stock ?? 0} قطعة)`)
        .join(' | ');
      return `• ${p.name_ar}: ${vars}`;
    });
    return { actionExecuted: false, answer: `📦 جرد المخزون والأسعار:\n${lines.join('\n')}` };
  }

  // 5. Orders
  if (/(طلب|طلبات|اوردر|order)/i.test(normQ)) {
    const orders = getServerOrders().slice(0, 8);
    if (orders.length === 0) return { actionExecuted: false, answer: '📦 لا توجد طلبات مسجلة حتى الآن.' };
    const lines = orders.map(
      (o) => `• ${o.id} | ${o.status} | ${o.total} ج.م | ${o.payment}`
    );
    return { actionExecuted: false, answer: `📦 آخر الطلبات (${orders.length}):\n${lines.join('\n')}` };
  }

  const cd = getCooldownMap();
  const hasGroq = Boolean(process.env.GROQ_API_KEY?.trim());
  const hint = !hasGroq
    ? '\n💡 تلميح: أعد تشغيل السيرفر (npm run dev) لتفعيل مفتاح Groq (Llama 3.3 70B) الجديد.'
    : cd.gemini || cd.openai || cd.groq
    ? '\n⏳ مزودو الذكاء الاصطناعي في تهدئة مؤقتة؛ تم الرد محلياً من قاعدة البيانات.'
    : '';

  return {
    actionExecuted: false,
    answer: [
      `📊 ملخص فوري للمتجر:`,
      `• المنتجات: ${quickMetrics.totalProducts} (نافد: ${quickMetrics.outOfStockCount} · منخفض: ${quickMetrics.lowStockCount})`,
      `• إجمالي الطلبات: ${quickMetrics.totalOrders} (تحويلات بانتظار المراجعة: ${quickMetrics.pendingClaimsCount})`,
      `• مشاكل السيستم المفتوحة: ${quickMetrics.openSentinelCount}`,
      `جرب الأوامر: /alerts أو /stock أو /lowstock أو /vault أو /sentinel${hint}`,
    ].join('\n'),
  };
}
