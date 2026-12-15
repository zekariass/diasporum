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

/**
 * Three-decimal currencies. The card provider takes these only in whole hundredths, so the backend
 * (AmountPrecision) refuses prices, shipping rates and fixed discounts that aren't multiples of 10
 * minor units (0.010).
 */
const THREE_DECIMAL_CURRENCIES = new Set(["BHD", "JOD", "KWD", "OMR", "TND"]);

/** Smallest step, in minor units, a seller-entered amount may move in (1 except three-decimal currencies). */
export function amountStepMinor(currencyCode: string | null | undefined): number {
  return currencyCode && THREE_DECIMAL_CURRENCIES.has(currencyCode.trim().toUpperCase()) ? 10 : 1;
}

/** "Use amounts in steps of 0.010" for currencies with a coarser step, else null. */
export function amountStepHint(currencyCode: string | null | undefined): string | null {
  const step = amountStepMinor(currencyCode);
  if (step === 1) return null;
  return `Use amounts in steps of ${fromMinor(step, currencyExponent(currencyCode))}`;
}

/**
 * The step hint when `text` parses to an amount that isn't a multiple of the currency's step; null
 * for blank/invalid input (other checks report those) and for amounts that are allowed.
 */
export function amountStepProblem(text: string, currencyCode: string | null | undefined): string | null {
  const step = amountStepMinor(currencyCode);
  if (step === 1) return null;
  const minor = toMinor(text, currencyExponent(currencyCode));
  if (!Number.isFinite(minor) || minor % step === 0) return null;
  return `${amountStepHint(currencyCode)}.`;
}
