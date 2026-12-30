/**
 * Checks and wording for the plan editor. Type-only imports: unit-tested directly
 * by Node's test runner.
 */
import type { PlanFeature, PlanPrice } from "./types";

export type Checked<T> = { ok: true; value: T } | { ok: false; error: string };

/** A whole number, or blank for "no limit" where the feature allows it. */
export function checkLimit(raw: string, required: boolean): Checked<number | null> {
  const text = raw.trim().replace(/,/g, "");
  if (text === "") {
    return required ? { ok: false, error: "Enter a limit for this feature." } : { ok: true, value: null };
  }
  if (!/^\d{1,9}$/.test(text)) return { ok: false, error: "The limit must be a whole number, 0 or more." };
  return { ok: true, value: Number(text) };
}

/** Major units, at most two decimals, kept as text so no precision is lost on the way to the API. */
export function checkAmount(raw: string): Checked<string> {
  const text = raw.trim();
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(text) || Number(text) <= 0) {
    return { ok: false, error: "Enter a price above zero, for example 4.99." };
  }
  return { ok: true, value: text };
}

/** The end of the chosen day in UTC, so a plan still works on its last day. Blank = no end. */
export function checkEndDate(raw: string, now = new Date()): Checked<string | null> {
  if (raw.trim() === "") return { ok: true, value: null };
  const end = new Date(`${raw.trim()}T23:59:59Z`);
  if (Number.isNaN(end.getTime())) return { ok: false, error: "Enter a valid end date." };
  if (end <= now) return { ok: false, error: "The end date must be in the future." };
  return { ok: true, value: end.toISOString() };
}

const months = (p: PlanPrice) => (p.billingInterval === "YEAR" ? 12 : 1) * p.intervalCount;

export interface YearlyDeal {
  market: string;
  currencyCode: string;
  /** Percent saved by paying yearly; 0 or less means yearly is no cheaper. */
  saving: number;
}

/** Compares each market's yearly price with twelve months of its monthly one. */
export function yearlyDeals(prices: readonly PlanPrice[]): YearlyDeal[] {
  const comparable = prices.filter((p) => p.billingInterval === "MONTH" || p.billingInterval === "YEAR");
  return comparable
    .filter((p) => months(p) === 12)
    .flatMap((yearly) => {
      const monthly = comparable.find(
        (p) =>
          months(p) === 1 &&
          p.countryId === yearly.countryId &&
          p.currencyCode === yearly.currencyCode &&
          p.billingArrangement === yearly.billingArrangement,
      );
      if (!monthly || Number(monthly.amount) <= 0) return [];
      return [
        {
          market: yearly.countryName ?? "All other countries",
          currencyCode: yearly.currencyCode,
          saving: Math.round((1 - Number(yearly.amount) / (12 * Number(monthly.amount))) * 100),
        },
      ];
    });
}

export function termLabel(price: Pick<PlanPrice, "billingInterval" | "intervalCount">): string {
  const unit = price.billingInterval === "YEAR" ? "year" : price.billingInterval === "MONTH" ? "month" : "";
  if (!unit) return "Once";
  return price.intervalCount === 1 ? `Every ${unit}` : `Every ${price.intervalCount} ${unit}s`;
}

export function featureSummary(f: PlanFeature): string {
  if (!f.enabled) return "Not included";
  if (f.kind === "SWITCH") return "Included";
  const limit = f.quantityLimit === null ? "No limit" : f.quantityLimit.toLocaleString("en-GB");
  return f.kind === "QUOTA" && f.quantityLimit !== null && f.resetPeriod
    ? `${limit} per ${f.resetPeriod.toLowerCase()}`
    : limit;
}

const MESSAGES: Record<string, string> = {
  BILLING_PLAN_NOT_FOUND: "That plan no longer exists. Reload the page.",
  BILLING_PLAN_TEXT_INVALID: "Give the plan a name. The name or description may also be too long.",
  BILLING_FEATURE_NOT_CONFIGURABLE: "That feature can't be set on this plan.",
  BILLING_LIMIT_REQUIRED: "Enter a limit for this feature.",
  INVALID_ENTITLEMENT_QUOTA: "That limit or reset period isn't valid.",
  BILLING_SETTING_INVALID: "One of the settings is outside its allowed range.",
  BILLING_PLAN_NOT_BUSINESS: "Choose a business plan.",
  BILLING_PLAN_END_INVALID: "The end date must be in the future.",
  BUSINESS_ACCOUNT_NOT_FOUND: "That business account no longer exists.",
  BILLING_PRICE_OPTION_INVALID: "Check the price, the term and the store product ID.",
  BILLING_TERM_NOT_MEASURABLE: "A prepaid price needs a monthly or yearly term.",
  BILLING_PRICE_NOT_AVAILABLE: "That price was already retired. Reload the page.",
  PLATFORM_ADMIN_REQUIRED: "Your account no longer has platform-admin access.",
};

export function billingError(code: string, fallbackMessage?: string): string {
  return (
    MESSAGES[code] ??
    (/CURRENCY/.test(code)
      ? "That currency isn't active on the platform."
      : /DUPLICATE|EXISTS|CONFLICT/.test(code)
        ? "This price already exists. Retire the old one first."
        : `${fallbackMessage || "The request could not be processed"} (${code})`)
  );
}
