import type { CampaignStatus, CampaignView } from "./types";

/** Formats integer minor units using the currency's own minor-unit exponent (JPY 0, GBP 2, KWD 3…). */
export function formatMinor(amountMinor: number | null | undefined, currencyCode: string): string {
  if (amountMinor === null || amountMinor === undefined) return "—";
  try {
    const formatter = new Intl.NumberFormat("en-GB", { style: "currency", currency: currencyCode });
    const digits = formatter.resolvedOptions().maximumFractionDigits ?? 2;
    return formatter.format(amountMinor / 10 ** digits);
  } catch {
    return `${(amountMinor / 100).toFixed(2)} ${currencyCode}`;
  }
}

/**
 * Parses a major-unit amount ("12.50") into integer minor units of the currency,
 * honouring its exponent. Null when malformed, non-positive, or too precise.
 */
export function parseMinor(input: string, currencyCode: string): number | null {
  const trimmed = input.trim();
  if (!/^\d+(\.\d+)?$/.test(trimmed)) return null;
  let digits = 2;
  try {
    digits = new Intl.NumberFormat("en-GB", { style: "currency", currency: currencyCode })
      .resolvedOptions().maximumFractionDigits ?? 2;
  } catch {
    return null;
  }
  const [whole, fraction = ""] = trimmed.split(".");
  if (fraction.length > digits) return null;
  const minor = Number(whole) * 10 ** digits + (fraction ? Number(fraction.padEnd(digits, "0")) : 0);
  return Number.isSafeInteger(minor) && minor > 0 ? minor : null;
}

/** Inverse display helper: minor units → editable major-unit string ("1250", "GBP" → "12.50"). */
export function majorString(amountMinor: number, currencyCode: string): string {
  let digits = 2;
  try {
    digits = new Intl.NumberFormat("en-GB", { style: "currency", currency: currencyCode })
      .resolvedOptions().maximumFractionDigits ?? 2;
  } catch {
    /* fall through to 2 */
  }
  return (amountMinor / 10 ** digits).toFixed(digits);
}

export function formatCount(n: number): string {
  return new Intl.NumberFormat("en-GB").format(n);
}

/** Absolute timestamp in the given IANA zone (campaign schedules use the campaign's timezone). */
export function formatDateTime(iso: string | null | undefined, timeZone = "UTC"): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  try {
    // dateStyle/timeStyle can't be combined with timeZoneName, so the zone is appended.
    const formatted = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone }).format(date);
    return `${formatted} ${timeZone === "UTC" ? "UTC" : `(${timeZone})`}`;
  } catch {
    return date.toISOString();
  }
}

/** "PREPAID_BUDGET" → "Prepaid budget". */
export function humanize(value: string | null | undefined): string {
  if (!value) return "—";
  const words = value.toLowerCase().replace(/_/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export type Tone = "neutral" | "warning" | "success" | "danger" | "info";

export const STATUS_META: Record<CampaignStatus, { label: string; tone: Tone }> = {
  DRAFT: { label: "Draft", tone: "neutral" },
  PENDING_REVIEW: { label: "Pending review", tone: "warning" },
  REJECTED: { label: "Rejected", tone: "danger" },
  PENDING_PAYMENT: { label: "Approved · awaiting payment", tone: "info" },
  ACTIVE: { label: "Active", tone: "success" },
  PAUSED: { label: "Paused", tone: "neutral" },
  BUDGET_EXHAUSTED: { label: "Budget exhausted", tone: "warning" },
  COMPLETED: { label: "Completed", tone: "neutral" },
  CANCELLED: { label: "Cancelled", tone: "neutral" },
};

export function statusMeta(status: string): { label: string; tone: Tone } {
  return STATUS_META[status as CampaignStatus] ?? { label: humanize(status), tone: "neutral" };
}

/** One-line pricing summary, e.g. "£2.50 CPM · budget £500.00" or "Flat fee £120.00". */
export function pricingSummary(c: CampaignView): string {
  if (c.pricingModel === "FIXED_FEE") return `Flat fee ${formatMinor(c.fixedFeeAmountMinor, c.currencyCode)}`;
  const bid = `${formatMinor(c.bidAmountMinor, c.currencyCode)} ${c.chargeModel}`;
  return `${bid} · budget ${formatMinor(c.budgetLimitMinor, c.currencyCode)}`;
}

/** Who pays: a business account or an individual user. */
export function advertiserLabel(c: CampaignView): { kind: "Business" | "Individual"; id: string | null } {
  return c.businessAccountId
    ? { kind: "Business", id: c.businessAccountId }
    : { kind: "Individual", id: c.individualUserId };
}
