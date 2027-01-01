/**
 * Prices as typed and as stored. The number of decimals follows ISO 4217 like the backend, not `Intl`,
 * which rounds several currencies to whole units for display (see the app's currency-exponent.ts).
 * No imports: unit-tested directly by Node's test runner.
 */

const ZERO_DECIMAL = new Set([
  "BIF", "CLP", "DJF", "GNF", "ISK", "JPY", "KMF", "KRW", "PYG", "RWF", "UGX", "UYI", "VND", "VUV", "XAF", "XOF", "XPF",
]);
const THREE_DECIMAL = new Set(["BHD", "IQD", "JOD", "KWD", "LYD", "OMR", "TND"]);
const FOUR_DECIMAL = new Set(["CLF", "UYW"]);

export function currencyExponent(code: string): number {
  if (ZERO_DECIMAL.has(code)) return 0;
  if (THREE_DECIMAL.has(code)) return 3;
  if (FOUR_DECIMAL.has(code)) return 4;
  return 2;
}

/** "12.50" or "12,5" → 1250. Null when it isn't an amount, is negative, or has too many decimals. */
export function toMinor(text: string, exponent: number): number | null {
  const match = /^(\d{1,12})(?:[.,](\d*))?$/.exec(text.trim());
  if (!match) return null;
  const decimals = match[2] ?? "";
  if (decimals.length > exponent) return null;
  return Number(match[1] + decimals.padEnd(exponent, "0"));
}

export function fromMinor(amountMinor: number, exponent: number): string {
  return (amountMinor / 10 ** exponent).toFixed(exponent);
}
