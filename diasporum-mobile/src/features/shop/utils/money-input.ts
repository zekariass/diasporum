/** Converting between seller-typed decimal prices and integer minor units. */

import { currencyExponent } from "@/shared/utils/currency-exponent";

/** ISO 4217 minor-unit digits as the backend counts them (JPY 0, KWD 3, MGA 2, ...); see shared/utils/currency-exponent. */
export { currencyExponent };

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
 * Currencies the card provider takes more coarsely than the backend's ISO minor units, so the backend
 * (AmountPrecision / StripeAmounts) refuses prices, shipping rates and fixed discounts that aren't a
 * multiple of the step. Three-decimal currencies (BHD, JOD, KWD, OMR, TND) go in whole hundredths (10
 * minor units, 0.010); the Malagasy ariary is two-decimal in ISO but zero-decimal at the provider, so
 * only whole ariary (100 minor units) can be charged.
 */
const AMOUNT_STEP_MINOR: Record<string, number> = {
  BHD: 10, JOD: 10, KWD: 10, OMR: 10, TND: 10,
  MGA: 100,
};

/** Smallest step, in minor units, a seller-entered amount may move in (1 unless the provider is coarser). */
export function amountStepMinor(currencyCode: string | null | undefined): number {
  return (currencyCode && AMOUNT_STEP_MINOR[currencyCode.trim().toUpperCase()]) || 1;
}

/** "Use amounts in steps of 0.010" (or "Use whole amounts…" for MGA) for currencies with a coarser step, else null. */
export function amountStepHint(currencyCode: string | null | undefined): string | null {
  const step = amountStepMinor(currencyCode);
  if (step === 1) return null;
  const exponent = currencyExponent(currencyCode);
  if (step % 10 ** exponent === 0) return "Use whole amounts, without decimals";
  return `Use amounts in steps of ${fromMinor(step, exponent)}`;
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
