/**
 * Input checks for the route and corridor forms, mirroring the backend and database rules so an
 * admin sees a precise message before a round trip. The backend remains the authority.
 * No imports: unit-tested directly by Node's test runner.
 */

export type Checked<T> = { ok: true; value: T } | { ok: false; error: string };

export const PRIORITY_DEFAULT = 100;
export const PRIORITY_MAX = 10000;
export const REASON_MIN = 3;
export const REASON_MAX = 500;
export const REFERENCE_MIN = 3;
export const REFERENCE_MAX = 200;
export const NOTES_MAX = 1000;

/** `^[A-Z][A-Z0-9_]*$` — the shape of payment methods and destination types in the database. */
const CODE_RE = /^[A-Z][A-Z0-9_]*$/;

/** Upper-cases and checks a code such as a payment method (CARD, MPESA, BANK_TRANSFER). */
export function checkCode(input: string, label: string): Checked<string> {
  const code = input.trim().toUpperCase().replace(/[\s-]+/g, "_");
  if (!CODE_RE.test(code)) {
    return { ok: false, error: `${label} must use letters, digits and underscores, starting with a letter (e.g. BANK_TRANSFER).` };
  }
  return { ok: true, value: code };
}

export function checkCurrency(input: string, label = "Currency"): Checked<string> {
  const code = input.trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(code)) return { ok: false, error: `${label} must be a three-letter currency code (e.g. GBP).` };
  return { ok: true, value: code };
}

/** Priority 0 to 10,000; blank means the default 100. Lower numbers are tried first. */
export function checkPriority(input: string): Checked<number> {
  const text = input.trim();
  if (text === "") return { ok: true, value: PRIORITY_DEFAULT };
  if (!/^\d+$/.test(text)) return { ok: false, error: `Priority must be a whole number from 0 to ${PRIORITY_MAX}.` };
  const n = Number(text);
  if (n > PRIORITY_MAX) return { ok: false, error: `Priority must be a whole number from 0 to ${PRIORITY_MAX}.` };
  return { ok: true, value: n };
}

/** Decimal places of a currency's minor unit (JPY 0, GBP 2, KWD 3); 2 if the runtime does not know the code. */
export function minorDigits(currency: string): number {
  try {
    return new Intl.NumberFormat("en-GB", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2;
  } catch {
    return 2;
  }
}

/** Major-unit text ("12.50") to integer minor units; null when malformed or finer than the currency allows. */
export function toMinor(input: string, currency: string): number | null {
  const text = input.trim();
  if (!/^\d+(\.\d+)?$/.test(text)) return null;
  const digits = minorDigits(currency);
  const [whole, fraction = ""] = text.split(".");
  if (fraction.length > digits) return null;
  const minor = Number(whole) * 10 ** digits + (fraction ? Number(fraction.padEnd(digits, "0")) : 0);
  return Number.isSafeInteger(minor) ? minor : null;
}

export interface Limits {
  minAmountMinor: number | null;
  maxAmountMinor: number | null;
}

/**
 * Optional amount window of a route, entered in major units of the route's currency. Blank = no
 * limit. A minimum may be 0; a maximum must be above 0 and not below the minimum.
 */
export function checkLimits(minInput: string, maxInput: string, currency: string): Checked<Limits> {
  let min: number | null = null;
  let max: number | null = null;
  if (minInput.trim() !== "") {
    min = toMinor(minInput, currency);
    if (min === null) return { ok: false, error: `Minimum amount must be a number with at most ${minorDigits(currency)} decimals.` };
  }
  if (maxInput.trim() !== "") {
    max = toMinor(maxInput, currency);
    if (max === null || max <= 0) {
      return { ok: false, error: `Maximum amount must be above zero, with at most ${minorDigits(currency)} decimals.` };
    }
  }
  if (min !== null && max !== null && max < min) {
    return { ok: false, error: "The maximum amount can't be below the minimum." };
  }
  return { ok: true, value: { minAmountMinor: min, maxAmountMinor: max } };
}

/** Reason for switching a route off: shown to other admins and kept in the audit log. */
export function checkReason(input: string): Checked<string> {
  const reason = input.trim();
  if (reason.length < REASON_MIN || reason.length > REASON_MAX) {
    return { ok: false, error: `Give a reason of ${REASON_MIN} to ${REASON_MAX} characters.` };
  }
  return { ok: true, value: reason };
}

/** Compliance reference of a corridor approval (ticket, licence or legal-review ID): 3 to 200 characters. */
export function checkComplianceReference(input: string): Checked<string> {
  const ref = input.trim();
  if (ref.length < REFERENCE_MIN || ref.length > REFERENCE_MAX) {
    return { ok: false, error: `Enter the compliance reference (${REFERENCE_MIN} to ${REFERENCE_MAX} characters).` };
  }
  return { ok: true, value: ref };
}

export function checkNotes(input: string): Checked<string | null> {
  const notes = input.trim();
  if (notes.length > NOTES_MAX) return { ok: false, error: `Notes can be up to ${NOTES_MAX} characters.` };
  return { ok: true, value: notes === "" ? null : notes };
}

/** A corridor joins two different countries: domestic sales (same country) need none. */
export function checkCorridorCountries(marketCountryId: string, payeeCountryId: string): Checked<true> {
  if (marketCountryId === payeeCountryId) {
    return { ok: false, error: "A corridor joins two different countries. Sales inside one country need no corridor." };
  }
  return { ok: true, value: true };
}
