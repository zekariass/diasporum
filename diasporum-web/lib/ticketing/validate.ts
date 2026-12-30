/**
 * Input checks for the ticketing console forms, mirroring `TicketingAdminController`'s bean
 * validation and `TicketFeeAdminService.validate`, so an admin gets a precise message before a
 * round trip. The backend remains the authority. Imports only erased types: unit-tested
 * directly by Node's test runner.
 */
import type { FeeModel, FeeRuleBody } from "./types.ts";

export type Checked<T> = { ok: true; value: T } | { ok: false; error: string };

export const REFERENCE_MAX = 200;
export const REASON_MIN = 3;
export const REASON_MAX = 2000;
export const COMMISSION_MAX_BPS = 5000;
export const SPLIT_MAX_BPS = 10000;
export const PAYOUT_DELAY_MAX_DAYS = 90;
export const FEE_MODEL_VALUES: readonly FeeModel[] = ["BUYER_PAYS", "ORGANISER_ABSORBS", "SPLIT"];

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: string): boolean {
  return UUID_RE.test(value);
}

/** Transfer reference of a payout or a refund paid by hand: 1 to 200 characters. */
export function checkReference(input: string): Checked<string> {
  const text = input.trim();
  if (text === "" || text.length > REFERENCE_MAX) {
    return { ok: false, error: `Enter the transfer reference (up to ${REFERENCE_MAX} characters).` };
  }
  return { ok: true, value: text };
}

/** A reason that is recorded and, for payouts, shown to the organiser: 3 to 2,000 characters. */
export function checkReason(input: string, label = "reason"): Checked<string> {
  const text = input.trim();
  if (text.length < REASON_MIN || text.length > REASON_MAX) {
    return { ok: false, error: `Give a ${label} of ${REASON_MIN} to ${REASON_MAX} characters.` };
  }
  return { ok: true, value: text };
}

/** Verification notes: optional unless `required`; null when blank. */
export function checkNotes(input: string, required: boolean): Checked<string | null> {
  const text = input.trim();
  if (text === "") {
    return required ? { ok: false, error: "Say why the account is rejected; the organiser needs to know what to fix." } : { ok: true, value: null };
  }
  if (text.length > REASON_MAX) return { ok: false, error: `Notes can be up to ${REASON_MAX} characters.` };
  return { ok: true, value: text };
}

/** "2.5" (percent) → 250 basis points. At most two decimals, 0 to `maxBps`. */
export function percentToBps(input: string, maxBps: number): number | null {
  const text = input.trim().replace(/%$/, "").trim();
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return null;
  const [whole, fraction = ""] = text.split(".");
  const bps = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  return Number.isSafeInteger(bps) && bps <= maxBps ? bps : null;
}

/** Decimal places of a currency's minor unit (JPY 0, GBP 2, KWD 3); 2 if the runtime does not know it. */
export function minorDigits(currency: string): number {
  try {
    return new Intl.NumberFormat("en-GB", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2;
  } catch {
    return 2;
  }
}

/** Major-unit text ("0.30") → integer minor units (30), zero allowed. Null when malformed or too precise. */
export function toMinorOrZero(input: string, currency: string): number | null {
  const text = input.trim();
  if (!/^\d+(\.\d+)?$/.test(text)) return null;
  const digits = minorDigits(currency);
  const [whole, fraction = ""] = text.split(".");
  if (fraction.length > digits) return null;
  const minor = Number(whole) * 10 ** digits + (fraction ? Number(fraction.padEnd(digits, "0")) : 0);
  return Number.isSafeInteger(minor) ? minor : null;
}

/** Optional non-negative major-unit amount ("50.00") as a number; null when blank. */
export function checkOptionalAmount(input: string, currency: string, label: string): Checked<number | null> {
  const text = input.trim();
  if (text === "") return { ok: true, value: null };
  const digits = minorDigits(currency);
  const re = digits === 0 ? /^\d+$/ : new RegExp(`^\\d+(\\.\\d{1,${digits}})?$`);
  if (!re.test(text)) {
    return { ok: false, error: `${label} must be an amount of zero or more, with at most ${digits} decimals for ${currency}.` };
  }
  return { ok: true, value: Number(text) };
}

/**
 * Splits a pasted list of ticket IDs (commas, spaces or new lines) into unique UUIDs.
 * Blank means "every refundable ticket of the order".
 */
export function parseIdList(input: string): Checked<string[]> {
  const ids = input
    .split(/[\s,;]+/)
    .map((s) => s.trim().toLowerCase())
    .filter((s) => s !== "");
  const bad = ids.find((id) => !UUID_RE.test(id));
  if (bad) return { ok: false, error: `"${bad}" is not a ticket ID.` };
  return { ok: true, value: [...new Set(ids)] };
}

/** The raw text fields of the publish-fee-rule form. */
export interface FeeRuleFields {
  countryId: string;
  eventCategoryId: string;
  commissionPercent: string;
  fixedFee: string;
  currencyCode: string;
  feeModel: string;
  organiserSplitPercent: string;
  minPayoutAmount: string;
  payoutDelayDays: string;
}

/** Checks the publish form and builds the request body. Blank country = global rule, blank category = all categories. */
export function checkFeeRule(f: FeeRuleFields): Checked<FeeRuleBody> {
  const countryId = f.countryId.trim() === "" ? null : f.countryId.trim();
  const eventCategoryId = f.eventCategoryId.trim() === "" ? null : f.eventCategoryId.trim();
  if (countryId !== null && !UUID_RE.test(countryId)) return { ok: false, error: "Choose a valid country." };
  if (eventCategoryId !== null && !UUID_RE.test(eventCategoryId)) return { ok: false, error: "Choose a valid event category." };

  const currencyCode = f.currencyCode.trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(currencyCode)) return { ok: false, error: "The currency must be a three-letter code such as GBP." };

  const commissionRateBps = percentToBps(f.commissionPercent, COMMISSION_MAX_BPS);
  if (commissionRateBps === null) {
    return { ok: false, error: `The commission must be a percentage from 0 to ${COMMISSION_MAX_BPS / 100}, with at most two decimals.` };
  }

  const fixedFeeMinor = f.fixedFee.trim() === "" ? 0 : toMinorOrZero(f.fixedFee, currencyCode);
  if (fixedFeeMinor === null) {
    return { ok: false, error: `The fixed fee must be an amount of zero or more, with at most ${minorDigits(currencyCode)} decimals for ${currencyCode}.` };
  }

  const feeModel = f.feeModel as FeeModel;
  if (!FEE_MODEL_VALUES.includes(feeModel)) return { ok: false, error: "Choose who pays the fee." };

  let organiserSplitBps: number | null = null;
  if (feeModel === "SPLIT") {
    organiserSplitBps = percentToBps(f.organiserSplitPercent, SPLIT_MAX_BPS);
    if (organiserSplitBps === null) {
      return { ok: false, error: "For a split fee, enter the organiser's share as a percentage from 0 to 100." };
    }
  }

  const minPayout = checkOptionalAmount(f.minPayoutAmount, currencyCode, "The minimum payout");
  if (!minPayout.ok) return minPayout;

  const delayText = f.payoutDelayDays.trim();
  const payoutDelayDays = Number(delayText);
  if (!/^\d+$/.test(delayText) || payoutDelayDays > PAYOUT_DELAY_MAX_DAYS) {
    return { ok: false, error: `The payout delay must be a whole number of days from 0 to ${PAYOUT_DELAY_MAX_DAYS}.` };
  }

  return {
    ok: true,
    value: {
      countryId,
      eventCategoryId,
      commissionRateBps,
      fixedFeeMinor,
      currencyCode,
      feeModel,
      organiserSplitBps,
      minPayoutAmount: minPayout.value,
      payoutDelayDays,
    },
  };
}
