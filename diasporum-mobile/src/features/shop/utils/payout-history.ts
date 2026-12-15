/**
 * Seller-facing wording for the payout history on the Earnings tab. Presentation only: amounts,
 * kinds and statuses come from the backend; nothing is computed here except the order breakdown
 * lines, which are the backend's own figures in display order. Codes are never shown as they are.
 */
import type { Money, PayoutBreakdown, SellerPayoutItem } from "../types/shop-types";
import { knownPayoutReasonMessage } from "./payment-labels";

const KIND_LABELS: Record<string, string> = {
  ORDER_PAYOUT: "Order payout",
  BALANCE_PAYOUT: "Balance payout",
  MANUAL_PAYOUT: "Bank or mobile money payout",
};

const STATUS_LABELS: Record<string, string> = {
  BLOCKED: "On hold",
  PENDING: "Scheduled",
  PROCESSING: "On its way",
  AWAITING_MANUAL_PAYMENT: "Being sent by our team",
  PAID: "Paid",
  PARTIALLY_REVERSED: "Partly taken back",
  REVERSED: "Taken back",
  FAILED: "Didn't go through",
  CANCELLED: "Cancelled",
};

/** StatusPill tone key for a payout status (the pill colours by these codes). */
const PILL_TONES: Record<string, string> = {
  BLOCKED: "PENDING",
  PENDING: "PENDING",
  PROCESSING: "PROCESSING",
  AWAITING_MANUAL_PAYMENT: "PROCESSING",
  PAID: "PAID",
  PARTIALLY_REVERSED: "PENDING",
  REVERSED: "CANCELLED",
  FAILED: "FAILED",
  CANCELLED: "CANCELLED",
};

/** "Order payout · SO-1001", "Balance payout", "Bank or mobile money payout · SO-1001". */
export function payoutTitle(item: Pick<SellerPayoutItem, "kind" | "sellerOrderNumber">): string {
  const kind = KIND_LABELS[item.kind] ?? "Payout";
  return item.sellerOrderNumber ? `${kind} · ${item.sellerOrderNumber}` : kind;
}

export function payoutStatusLabel(status: string): string {
  return STATUS_LABELS[status] ?? "In progress";
}

export function payoutStatusTone(status: string): string {
  return PILL_TONES[status] ?? "PROCESSING";
}

/** One plain sentence about where the payout stands, or null when the status says it all. */
export function payoutStatusDetail(item: Pick<SellerPayoutItem, "kind" | "status" | "reason" | "reversed"
  | "destinationLabel">, formatMoney: (money: Money) => string): string | null {
  const to = item.destinationLabel ? ` to ${item.destinationLabel}` : "";
  switch (item.status) {
    case "BLOCKED":
      return knownPayoutReasonMessage(item.reason)
        ?? "These earnings can't be paid out yet. Check your payout settings.";
    case "PENDING":
      return item.kind === "BALANCE_PAYOUT"
        ? "Money left in your balance after refunds, disputes or adjustments, paid out on its own."
        : "This payout is scheduled and will be sent soon.";
    case "PROCESSING":
      return `This payout is on its way${to}.`;
    case "AWAITING_MANUAL_PAYMENT":
      return `Our finance team will send this payout${to}. We'll let you know when it's paid.`;
    case "PARTIALLY_REVERSED":
      return `${formatMoney(item.reversed)} of this payout was taken back for a refund or dispute.`;
    case "REVERSED":
      return "This payout was taken back for a refund or dispute.";
    case "FAILED":
      return item.reason === "MANUAL_PAYOUT_FAILED"
        ? "We couldn't pay this into your payout account. The money is back in your available balance. "
          + "Check your payout details."
        : "This payout didn't go through. The money is safe in your balance and will be paid again.";
    case "CANCELLED":
      return "This payout was cancelled. Anything still owed to you is paid with a later balance payout.";
    default:
      return null;
  }
}

/** A money line of an order breakdown; `deduct` lines are shown with a minus sign. */
export interface BreakdownLine {
  label: string;
  money: Money;
  deduct: boolean;
}

/** The platform's tax share as Money, in the order's currency. */
export function platformTaxMoney(platformTaxMinor: number | null | undefined, like: Money): Money | null {
  if (!platformTaxMinor || platformTaxMinor <= 0) return null;
  return { amountMinor: platformTaxMinor, currencyCode: like.currencyCode, exponent: like.exponent };
}

export const PLATFORM_TAX_LABEL = "Tax collected and paid by Diasporum";

/**
 * Order total − commission − tax kept by Diasporum = your net; − deductions = this payout.
 * Zero lines (no commission, no platform tax, nothing deducted) are left out.
 */
export function payoutBreakdownLines(breakdown: PayoutBreakdown, payout: Money): BreakdownLine[] {
  const lines: BreakdownLine[] = [{ label: "Order total", money: breakdown.orderTotal, deduct: false }];
  if (breakdown.commission.amountMinor > 0) {
    lines.push({ label: "Commission", money: breakdown.commission, deduct: true });
  }
  const tax = platformTaxMoney(breakdown.platformTaxMinor, breakdown.orderTotal);
  if (tax) lines.push({ label: PLATFORM_TAX_LABEL, money: tax, deduct: true });
  if (breakdown.deductions.amountMinor > 0) {
    lines.push({ label: "Your net", money: breakdown.sellerNet, deduct: false });
    lines.push({ label: "Refunds, disputes and other deductions", money: breakdown.deductions, deduct: true });
  }
  lines.push({ label: "This payout", money: payout, deduct: false });
  return lines;
}

/** "3 Dec 2026" (locale order), or "" for a missing/invalid date. */
export function payoutDate(iso: string | null | undefined): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  try {
    return date.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

/** "Paid 3 Dec 2026", else "Created 1 Dec 2026". */
export function payoutDateLine(item: Pick<SellerPayoutItem, "createdAt" | "paidAt">): string {
  const paid = payoutDate(item.paidAt);
  if (paid) return `Paid ${paid}`;
  const created = payoutDate(item.createdAt);
  return created ? `Created ${created}` : "";
}
