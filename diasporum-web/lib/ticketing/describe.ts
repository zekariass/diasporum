/**
 * Plain-language descriptions for the ticketing console: money, fee rules, which actions a
 * payout allows in its status, and masked payout-account details. Pure functions (unit-tested);
 * imports only erased types and the console's format helpers.
 */
import { formatMinor, humanize } from "../ads/format.ts";
import type { Decimal, FeeRule, OrganiserPayout, PayoutAccount } from "./types.ts";

/** A major-unit `BigDecimal` amount in its currency ("£12.50"); "—" when absent or not a number. */
export function formatAmount(amount: Decimal | null | undefined, currency: string): string {
  if (amount === null || amount === undefined || amount === "") return "—";
  const n = typeof amount === "number" ? amount : Number(amount);
  if (!Number.isFinite(n)) return String(amount);
  try {
    return new Intl.NumberFormat("en-GB", { style: "currency", currency }).format(n);
  } catch {
    return `${n.toFixed(2)} ${currency}`;
  }
}

/** 250 → "2.5%". */
export function bpsToPercent(bps: number | null | undefined): string {
  if (bps === null || bps === undefined) return "—";
  return `${Number((bps / 100).toFixed(2))}%`;
}

/** Basis points as an editable percentage ("2.5"); blank for null. */
export function bpsToPercentInput(bps: number | null | undefined): string {
  return bps === null || bps === undefined ? "" : String(Number((bps / 100).toFixed(2)));
}

export const FEE_MODEL_LABELS: Record<string, string> = {
  BUYER_PAYS: "Buyer pays the fee",
  ORGANISER_ABSORBS: "Organiser absorbs the fee",
  SPLIT: "Split between buyer and organiser",
};

/** Who bears the fee, with the organiser's share for a split. */
export function feeModelText(rule: Pick<FeeRule, "feeModel" | "organiserSplitBps">): string {
  if (rule.feeModel === "SPLIT") {
    return `Split: organiser pays ${bpsToPercent(rule.organiserSplitBps)}, buyer the rest`;
  }
  return FEE_MODEL_LABELS[rule.feeModel] ?? humanize(rule.feeModel);
}

/** "2.5% + £0.30 per ticket" (the fixed part only when it is not zero). */
export function feeText(rule: Pick<FeeRule, "commissionRateBps" | "fixedFeeMinor" | "currencyCode">): string {
  const pct = bpsToPercent(rule.commissionRateBps);
  return rule.fixedFeeMinor > 0 ? `${pct} + ${formatMinor(rule.fixedFeeMinor, rule.currencyCode)} per ticket` : `${pct} per ticket`;
}

/** Where a rule applies: "Global" / "Kenya (KE)", and "all categories" / the category key. */
export function feeRuleScope(
  rule: Pick<FeeRule, "countryId" | "countryCode" | "eventCategoryId" | "eventCategoryKey">,
  countryNames: ReadonlyMap<string, string>,
): { market: string; category: string } {
  const market = rule.countryId
    ? (countryNames.get(rule.countryId) ?? rule.countryCode ?? "Unknown country")
    : "Global (every market without its own rule)";
  const category = rule.eventCategoryId ? humanize(rule.eventCategoryKey ?? "Unknown category") : "All event categories";
  return { market, category };
}

/** What happens when a rule is deactivated without a replacement. */
export function deactivateImpact(rule: Pick<FeeRule, "countryId" | "eventCategoryId">): string {
  if (rule.eventCategoryId) {
    return "Paid tickets in this category fall back to the market's all-categories rule, then the global rule. If none is left, paid ticket sales are refused.";
  }
  if (rule.countryId) {
    return "Paid tickets in this market fall back to the global rule. If there is none, paid ticket sales here are refused.";
  }
  return "Markets without their own rule have no fee rule left, and their paid ticket sales are refused until a rule is published.";
}

export type PayoutAction = "approve" | "hold" | "release" | "reject" | "complete" | "fail";

/**
 * The actions the backend accepts in each payout status (see `OrganiserPayoutService`):
 * PENDING → approve, hold or cancel; ON_HOLD → approve, release or cancel;
 * PROCESSING → complete (transfer made) or fail. Final statuses allow nothing.
 */
export function payoutActions(status: string): PayoutAction[] {
  switch (status) {
    case "PENDING":
      return ["approve", "hold", "reject"];
    case "ON_HOLD":
      return ["approve", "release", "reject"];
    case "PROCESSING":
      return ["complete", "fail"];
    default:
      return [];
  }
}

export const PAYOUT_STATUS_TONE: Record<string, "neutral" | "warning" | "success" | "danger" | "info"> = {
  PENDING: "warning",
  ON_HOLD: "neutral",
  PROCESSING: "info",
  COMPLETED: "success",
  FAILED: "danger",
  CANCELLED: "neutral",
};

/** "12 sold · 1 refunded". */
export function ticketCounts(p: Pick<OrganiserPayout, "ticketsSoldCount" | "ticketsRefundedCount">): string {
  return `${p.ticketsSoldCount} sold · ${p.ticketsRefundedCount} refunded`;
}

/** Shows only the last four characters: "GB29NWBK60161331926819" → "•••• 6819". */
export function maskTail(value: string | null | undefined): string | null {
  if (!value) return null;
  const compact = value.replace(/\s+/g, "");
  if (compact.length <= 4) return "••••";
  return `•••• ${compact.slice(-4)}`;
}

/**
 * A one-line, masked description of a payout account for lists — never the clear numbers.
 * The admin list endpoint returns clear values, so this runs on the server and only its result
 * reaches the page; the clear details are fetched on an explicit "Reveal details" click.
 */
export function maskedAccountLine(a: Pick<PayoutAccount, "payoutMethod" | "bankName" | "iban" | "accountNumber" | "mobileMoneyProvider" | "mobileMoneyPhone">): string {
  if (a.payoutMethod === "BANK_ACCOUNT") {
    const number = maskTail(a.iban) ?? maskTail(a.accountNumber);
    return ["Bank account", a.bankName, number].filter(Boolean).join(" · ");
  }
  if (a.payoutMethod === "MOBILE_MONEY") {
    return ["Mobile money", a.mobileMoneyProvider, maskTail(a.mobileMoneyPhone)].filter(Boolean).join(" · ");
  }
  return humanize(a.payoutMethod);
}

/** Label/value rows of the clear account details, for the reveal panel. Empty values are left out. */
export function accountDetailRows(a: PayoutAccount): { label: string; value: string }[] {
  const rows: { label: string; value: string | null | undefined }[] = [
    { label: "Account holder", value: a.accountHolderName },
    { label: "Bank", value: a.bankName },
    { label: "IBAN", value: a.iban },
    { label: "Account number", value: a.accountNumber },
    ...Object.entries(a.bankDetails ?? {}).map(([k, v]) => ({ label: humanize(k), value: v })),
    { label: "Mobile-money provider", value: a.mobileMoneyProvider },
    { label: "Mobile-money number", value: a.mobileMoneyPhone },
    ...Object.entries(a.otherDetails ?? {}).map(([k, v]) => ({ label: humanize(k), value: v })),
    { label: "Currency", value: a.currencyCode },
  ];
  return rows.filter((r): r is { label: string; value: string } => typeof r.value === "string" && r.value.trim() !== "");
}
