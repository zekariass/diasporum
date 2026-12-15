/**
 * Seller "new discount code" form → backend `DiscountCodeInput`.
 *
 * Mirrors `DiscountService.validate` so the request is accepted first time:
 *  - types are PERCENTAGE | FIXED_AMOUNT | FREE_SHIPPING;
 *  - FREE_SHIPPING carries no value; FIXED_AMOUNT needs a 3-letter currency and its
 *    value is in the currency's minor units; PERCENTAGE is 0 < value <= 100;
 *  - startsAt/endsAt are required and endsAt must be after startsAt;
 *  - minimumOrderAmountMinor is compared against the cart's minor-unit subtotal,
 *    so it uses the same currency exponent as the code.
 */
import type { DiscountCodeInput } from "../types/shop-types";
import { amountStepProblem, currencyExponent, toMinor } from "./money-input";

export type DiscountKind = "PERCENTAGE" | "FIXED_AMOUNT" | "FREE_SHIPPING";

export const DISCOUNT_KINDS: { key: DiscountKind; label: string }[] = [
  { key: "PERCENTAGE", label: "Percent off" },
  { key: "FIXED_AMOUNT", label: "Amount off" },
  { key: "FREE_SHIPPING", label: "Free shipping" },
];

export interface DiscountDraft {
  code: string;
  kind: DiscountKind;
  value: string;
  minOrder: string;
  usageLimit: string;
  /** ISO 4217, upper-case; the shop's market currency unless the seller changes it. */
  currency: string;
  /** Local calendar dates, YYYY-MM-DD. */
  startsOn: string;
  endsOn: string;
}

const DAY_MS = 24 * 60 * 60 * 1000;

function isoDate(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

function parseLocalDate(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Starts today, ends in 30 days. */
export function defaultDiscountWindow(now: Date = new Date()): { startsOn: string; endsOn: string } {
  return { startsOn: isoDate(now), endsOn: isoDate(new Date(now.getTime() + 30 * DAY_MS)) };
}

export function emptyDiscountDraft(currency = "", now: Date = new Date()): DiscountDraft {
  return {
    code: "", kind: "PERCENTAGE", value: "", minOrder: "", usageLimit: "", currency,
    ...defaultDiscountWindow(now),
  };
}

/**
 * The code is live from `startsOn` (immediately when that is today) until the end of `endsOn`
 * in the seller's local time.
 */
export function discountWindow(
  startsOn: string,
  endsOn: string,
  now: Date = new Date(),
): { startsAt: string; endsAt: string } | { error: string } {
  const start = parseLocalDate(startsOn);
  const end = parseLocalDate(endsOn);
  if (!start || !end) return { error: "Choose when the code starts and ends." };
  const startsAt = isoDate(start) === isoDate(now) ? now : start;
  const endsAt = new Date(end.getFullYear(), end.getMonth(), end.getDate(), 23, 59, 59, 999);
  if (endsAt.getTime() <= now.getTime()) return { error: "The end date has already passed." };
  if (endsAt.getTime() <= startsAt.getTime()) return { error: "The end date must be after the start date." };
  return { startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString() };
}

export function buildDiscountInput(
  draft: DiscountDraft,
  now: Date = new Date(),
): { input: DiscountCodeInput } | { error: string } {
  const code = draft.code.trim().toUpperCase();
  if (code.length < 3 || code.length > 64 || !/^[A-Z0-9_-]+$/.test(code)) {
    return { error: "Codes are 3–64 characters: letters, numbers, - and _." };
  }

  const currency = draft.currency.trim().toUpperCase();
  const currencyValid = /^[A-Z]{3}$/.test(currency);
  if (draft.kind === "FIXED_AMOUNT" && !currencyValid) {
    return { error: "Choose the currency this amount is in." };
  }
  const exponent = currencyExponent(currencyValid ? currency : null);

  let discountValue: number | null = null;
  if (draft.kind === "PERCENTAGE") {
    const percent = Number(draft.value.trim().replace(",", "."));
    if (!draft.value.trim() || !Number.isFinite(percent) || percent <= 0 || percent > 100) {
      return { error: "Enter a percentage between 0 and 100." };
    }
    discountValue = percent;
  } else if (draft.kind === "FIXED_AMOUNT") {
    const minor = toMinor(draft.value, exponent);
    if (!Number.isFinite(minor) || minor <= 0) return { error: `Enter the amount off in ${currency}.` };
    const off = amountStepProblem(draft.value, currency);
    if (off) return { error: off };
    discountValue = minor;
  }

  let minimumOrderAmountMinor: number | null = null;
  if (draft.minOrder.trim()) {
    if (!currencyValid) return { error: "Choose a currency for the minimum order." };
    const minor = toMinor(draft.minOrder, exponent);
    if (!Number.isFinite(minor) || minor < 0) return { error: "Enter the minimum order as a number." };
    minimumOrderAmountMinor = minor;
  }

  let totalUsageLimit: number | null = null;
  if (draft.usageLimit.trim()) {
    const limit = Number(draft.usageLimit.trim());
    if (!Number.isInteger(limit) || limit < 1) return { error: "The usage limit must be a whole number of 1 or more." };
    totalUsageLimit = limit;
  }

  const window = discountWindow(draft.startsOn, draft.endsOn, now);
  if ("error" in window) return window;

  return {
    input: {
      code,
      discountType: draft.kind,
      // FREE_SHIPPING must not carry a value (FREE_SHIPPING_HAS_NO_VALUE).
      discountValue,
      currencyCode: currencyValid ? currency : null,
      minimumOrderAmountMinor,
      totalUsageLimit,
      startsAt: window.startsAt,
      endsAt: window.endsAt,
    },
  };
}

/** "10% off", "£5.00 off", "Free shipping" — amounts use the code's own currency exponent. */
export function discountSummary(
  code: { discountType: string; discountValue: number | null; currencyCode: string | null },
  formatAmount: (minor: number, currencyCode: string | null) => string,
): string {
  if (code.discountType === "PERCENTAGE") return `${code.discountValue}% off`;
  if (code.discountType === "FREE_SHIPPING") return "Free shipping";
  return `${formatAmount(Number(code.discountValue ?? 0), code.currencyCode)} off`;
}
