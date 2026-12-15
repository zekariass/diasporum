/**
 * Minor-unit exponent (digits after the decimal point) of a currency, as the backend counts it.
 *
 * Every `*_minor` amount the API sends or accepts is scaled by ISO 4217 (`currencies.minor_unit`, and
 * `java.util.Currency` for the `Money.exponent` it returns). That is deliberately NOT what `Intl` reports:
 * Intl follows CLDR, which rounds many currencies to whole units for display (MGA, IQD, ALL, LAK, IDR, IRR,
 * AFN, LBP, MMK, SOS, SYP, YER, ...). Reading an amount with the CLDR exponent would shift it by 10x or 100x.
 * Madagascar's ariary is the notable one: ISO says 2, CLDR says 0, Stripe charges it with 0 and the backend
 * converts (StripeAmounts), so the app must scale MGA by 2 like the backend does.
 *
 * Only the currencies that are not two-decimal are listed; everything else, including unknown codes, is 2.
 */

const ZERO_DECIMAL = new Set([
  "BIF", "CLP", "DJF", "GNF", "ISK", "JPY", "KMF", "KRW", "PYG", "RWF", "UGX", "UYI", "VND", "VUV",
  "XAF", "XOF", "XPF",
]);
const THREE_DECIMAL = new Set(["BHD", "IQD", "JOD", "KWD", "LYD", "OMR", "TND"]);
const FOUR_DECIMAL = new Set(["CLF", "UYW"]);

export function currencyExponent(currencyCode: string | null | undefined): number {
  const code = currencyCode?.trim().toUpperCase();
  if (!code) return 2;
  if (ZERO_DECIMAL.has(code)) return 0;
  if (THREE_DECIMAL.has(code)) return 3;
  if (FOUR_DECIMAL.has(code)) return 4;
  return 2;
}
