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

/**
 * "12,50" → 1250 (exponent 2), "500" → 500 (exponent 0), "1.005" → 101 (half-up, no float drift).
 * Returns NaN for blank/invalid input (including exponent notation).
 */
export function toMinor(text: string, exponent: number): number {
  const trimmed = text.trim().replace(",", ".");
  if (!/^-?(\d+\.?\d*|\.\d+)$/.test(trimmed)) return Number.NaN;
  // Shifting the decimal point in the string keeps 1.005 exact; multiplying doubles would not.
  const shifted = Math.round(Number(`${trimmed}e${exponent}`));
  return Number.isSafeInteger(shifted) ? shifted : Number.NaN;
}

/** 1250 → "12.50" (exponent 2). */
export function fromMinor(amountMinor: number, exponent: number): string {
  return (amountMinor / 10 ** exponent).toFixed(exponent);
}
