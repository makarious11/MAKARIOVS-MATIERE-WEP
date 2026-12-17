import { z } from 'zod';

/**
 * Shared Zod schemas for public API request bodies.
 * Structural validation only — text sanitization still runs through sanitizeText().
 */

const trimmed = (min: number, max: number) => z.string().trim().min(min).max(max);

export const reviewBodySchema = z.object({
  name: trimmed(2, 80),
  body: trimmed(3, 1000),
  rating: z.coerce.number().int().min(1).max(5).default(5),
  product_slug: z.string().trim().max(120).optional(),
});

export const contactBodySchema = z.object({
  name: trimmed(2, 100),
  email: trimmed(5, 140),
  phone: z.string().trim().max(24).optional().default(''),
  subject: z.string().trim().max(120).optional().default('General Inquiry'),
  message: trimmed(5, 2000),
});

export const newsletterBodySchema = z.object({
  email: trimmed(5, 160),
});

export const couponApplyBodySchema = z.object({
  code: trimmed(1, 32),
  subtotal: z.coerce.number().min(0).max(10_000_000).default(0),
});

/** Spam heuristics for public free-text (reviews/contact): links, emails, phone numbers, repeated chars. */
export function looksLikeSpam(text: string): boolean {
  const t = text.toLowerCase();
  if (/(https?:\/\/|www\.|\.(com|net|org|ru|xyz|top|shop|site)\b)/i.test(t)) return true;
  if (/[\w.+-]+@[\w-]+\.[\w.]+/.test(t)) return true;
  if (/(\+?\d[\s-]?){9,}/.test(t)) return true;
  if (/(.)\1{9,}/.test(t)) return true;
  return false;
}
