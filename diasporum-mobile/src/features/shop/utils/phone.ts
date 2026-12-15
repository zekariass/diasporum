/**
 * Buyer phone for the checkout quote (`QuoteRequest.phone`). Couriers may call it, so we ask for it
 * but never require it. The backend accepts E.164 only: "+" and 6–15 digits (`CheckoutService.quote`).
 */

/** Strips spaces, dots, dashes and brackets, and turns a leading 00 into "+". */
export function normalizePhone(text: string): string {
  const compact = text.trim().replace(/[\s().-]/g, "");
  return compact.startsWith("00") ? `+${compact.slice(2)}` : compact;
}

export function isValidE164(phone: string): boolean {
  return /^\+[0-9]{6,15}$/.test(phone);
}

/** Blank → no phone; otherwise the normalized E.164 number or a field error. */
export function parsePhone(text: string): { phone: string | null } | { error: string } {
  if (!text.trim()) return { phone: null };
  const phone = normalizePhone(text);
  return isValidE164(phone)
    ? { phone }
    : { error: "Use the international format, e.g. +44 7700 900123." };
}
