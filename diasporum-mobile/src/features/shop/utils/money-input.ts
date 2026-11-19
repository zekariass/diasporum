/** Converting between seller-typed decimal prices and integer minor units. */

/** ISO 4217 minor-unit digits (JPY 0, KWD 3, …); falls back to 2. */
export function currencyExponent(currencyCode: string | null | undefined): number {
  if (!currencyCode) return 2;
  try {
    const digits = new Intl.NumberFormat("en", { style: "currency", currency: currencyCode.trim() })
      .resolvedOptions().maximumFractionDigits;
    return typeof digits === "number" && digits >= 0 ? digits : 2;
  } catch {
    return 2;
  }
}

/** "12,50" → 1250 (exponent 2). Returns NaN for blank/invalid input. */
export function toMinor(text: string, exponent: number): number {
  const trimmed = text.trim().replace(",", ".");
  if (!trimmed) return Number.NaN;
  const value = Number(trimmed);
  return Number.isFinite(value) ? Math.round(value * 10 ** exponent) : Number.NaN;
}

/** 1250 → "12.50" (exponent 2). */
export function fromMinor(amountMinor: number, exponent: number): string {
  return (amountMinor / 10 ** exponent).toFixed(exponent);
}
