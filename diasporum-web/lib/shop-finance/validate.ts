/**
 * Client-independent input checks mirroring the backend's rules, so admins get a precise
 * message before a round trip. The backend remains the authority (it re-checks everything).
 * No imports: unit-tested directly by Node's test runner.
 */

export const REFERENCE_MIN = 3;
export const REFERENCE_MAX = 120;
export const NOTE_MAX = 1000;
export const FAILED_REASON_MIN = 5;
export const RELEASE_REASON_MIN = 10;
export const RESOLUTION_NOTE_MIN = 10;

export type Checked<T> = { ok: true; value: T } | { ok: false; error: string };

export interface PaidInput {
  reference: string;
  note: string | null;
}

/** Mark-paid input: reference 3-120 chars, optional note up to 1,000. */
export function checkPaid(referenceInput: string, noteInput: string): Checked<PaidInput> {
  const reference = referenceInput.trim();
  if (reference.length < REFERENCE_MIN || reference.length > REFERENCE_MAX) {
    return { ok: false, error: `Enter the payment reference (${REFERENCE_MIN} to ${REFERENCE_MAX} characters).` };
  }
  if (noteInput.length > NOTE_MAX) {
    return { ok: false, error: `The note can be up to ${NOTE_MAX} characters.` };
  }
  const note = noteInput.trim();
  return { ok: true, value: { reference, note: note === "" ? null : note } };
}

/** Mark-failed input: a reason of at least 5 characters, up to 1,000. */
export function checkFailed(reasonInput: string): Checked<string> {
  const reason = reasonInput.trim();
  if (reason.length < FAILED_REASON_MIN || reason.length > NOTE_MAX) {
    return { ok: false, error: `Give a reason of ${FAILED_REASON_MIN} to ${NOTE_MAX} characters.` };
  }
  return { ok: true, value: reason };
}

/** A free-text justification with a minimum length (early release, reconciliation resolution). */
export function checkNote(input: string, min: number, label = "reason"): Checked<string> {
  const text = input.trim();
  if (text.length < min || text.length > NOTE_MAX) {
    return { ok: false, error: `Give a ${label} of ${min} to ${NOTE_MAX} characters.` };
  }
  return { ok: true, value: text };
}

/**
 * Parses "gbp, USD eur" into upper-case, de-duplicated three-letter codes (order kept).
 * Fails on anything that is not a three-letter code, and on an empty list.
 */
export function parseCurrencyList(input: string): Checked<string[]> {
  const tokens = input
    .split(/[\s,;]+/)
    .map((t) => t.trim().toUpperCase())
    .filter((t) => t !== "");
  if (tokens.length === 0) return { ok: false, error: "List at least one currency." };
  const bad = tokens.find((t) => !/^[A-Z]{3}$/.test(t));
  if (bad) return { ok: false, error: `"${bad}" is not a three-letter currency code.` };
  return { ok: true, value: [...new Set(tokens)] };
}

export type TaxLiability = "AUTO" | "PLATFORM" | "SELLER";
export const TAX_LIABILITIES: TaxLiability[] = ["AUTO", "PLATFORM", "SELLER"];

/** Form value for a market's stored liability: null (automatic) shows as AUTO. */
export function taxLiabilityToForm(stored: string | null | undefined): TaxLiability {
  return stored === "PLATFORM" || stored === "SELLER" ? stored : "AUTO";
}

export function isTaxLiability(value: string): value is TaxLiability {
  return (TAX_LIABILITIES as string[]).includes(value);
}

/** Reads a settlement-currency array that the API may send as an array or a Postgres literal "{GBP,USD}". */
export function readCurrencyArray(value: unknown): string[] | null {
  if (value === null || value === undefined) return null;
  if (Array.isArray(value)) return value.filter((v): v is string => typeof v === "string");
  if (typeof value === "string") {
    const inner = value.replace(/^\{|\}$/g, "").trim();
    return inner === "" ? [] : inner.split(",").map((s) => s.trim().replace(/"/g, ""));
  }
  return null;
}

/**
 * Datetime-local value ("2026-12-01T09:00") -> ISO instant in UTC, or null when blank/invalid.
 * Admin windows are entered in UTC, matching how every timestamp in the console is shown.
 */
export function utcInstant(local: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(local)) return null;
  const date = new Date(`${local}:00Z`);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}
