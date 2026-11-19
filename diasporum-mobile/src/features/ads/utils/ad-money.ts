/**
 * Minor-unit money helpers for ad budgets. The backend stores every amount as
 * an integer in the campaign currency's minor unit; the exponent comes from
 * ISO 4217 via Intl (falls back to 2 when Intl doesn't know the code).
 */

export function currencyExponent(currencyCode: string): number {
  try {
    const digits = new Intl.NumberFormat("en", {
      style: "currency",
      currency: currencyCode,
    }).resolvedOptions().maximumFractionDigits;
    return typeof digits === "number" ? digits : 2;
  } catch {
    return 2;
  }
}

/**
 * Parses a user-typed major-unit amount ("12.50") into minor units (1250).
 * Returns null for blank, malformed, negative, or over-precise input
 * (bids, like every backend amount, are whole minor units).
 */
export function toMinor(text: string, currencyCode: string): number | null {
  const value = text.trim().replace(/,/g, "");
  if (!value) return null;
  const exponent = currencyExponent(currencyCode);
  const pattern =
    exponent === 0 ? /^\d+$/ : new RegExp(`^\\d+(\\.\\d{1,${exponent}})?$`);
  if (!pattern.test(value)) return null;
  const [whole, fraction = ""] = value.split(".");
  const minor =
    Number(whole) * 10 ** exponent + Number(fraction.padEnd(exponent, "0") || "0");
  return Number.isSafeInteger(minor) ? minor : null;
}

/** Minor units → plain editable major-unit string ("1250" → "12.50"). */
export function fromMinor(minor: number | null | undefined, currencyCode: string): string {
  if (minor === null || minor === undefined) return "";
  const exponent = currencyExponent(currencyCode);
  if (exponent === 0) return String(minor);
  const sign = minor < 0 ? "-" : "";
  const abs = Math.abs(minor);
  const whole = Math.floor(abs / 10 ** exponent);
  const fraction = String(abs % 10 ** exponent).padStart(exponent, "0");
  return `${sign}${whole}.${fraction}`;
}

/** Display string with currency symbol, e.g. "£12.50". */
export function formatMinor(minor: number | null | undefined, currencyCode: string): string {
  if (minor === null || minor === undefined) return "—";
  const exponent = currencyExponent(currencyCode);
  try {
    return new Intl.NumberFormat(undefined, {
      style: "currency",
      currency: currencyCode,
    }).format(minor / 10 ** exponent);
  } catch {
    return `${fromMinor(minor, currencyCode)} ${currencyCode}`;
  }
}
