/**
 * Organiser sales dashboard — pure helpers: money totals from the ledger,
 * payout eligibility copy, refund / payout status labels and tones, and
 * friendly copy for dashboard error codes.
 */

import { formatAmount } from "@/features/billing/utils/billing-format";
import type {
  OrganiserPayout,
  PayoutAccount,
  PayoutEligibility,
  SalesSummary,
  TicketRefund,
} from "../types/ticket-types";
import { friendlyTicketMessage, ticketErrorCode } from "./ticket-errors";
import type { StatusTone } from "./ticket-order-state";

export interface SalesMoney {
  /** Ticket revenue credited to the organiser (after discounts). */
  gross: number;
  /** Booking fees the organiser absorbed, net of fees returned on refunds. */
  fees: number;
  /** Ticket value taken back by refunds. */
  refunds: number;
  /** Already transferred to the organiser. */
  paidOut: number;
  /** What is left in the event's ledger. */
  balance: number;
}

const credit = (s: SalesSummary, type: string) => s.ledgerByEntryType[type]?.credit ?? 0;
const debit = (s: SalesSummary, type: string) => s.ledgerByEntryType[type]?.debit ?? 0;
const round2 = (n: number) => Math.round(n * 100) / 100;

export function salesMoney(s: SalesSummary): SalesMoney {
  return {
    gross: round2(credit(s, "TICKET_SALE")),
    fees: round2(Math.max(0, debit(s, "PLATFORM_FEE") - credit(s, "FEE_REFUND"))),
    refunds: round2(debit(s, "REFUND_DEDUCTION")),
    paidOut: round2(debit(s, "PAYOUT")),
    balance: round2(s.payout.ledgerBalance),
  };
}

export function money(amount: number, currency: string | null): string {
  return currency ? formatAmount(amount, currency) : amount.toFixed(2);
}

function shortDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

/** One line explaining whether a payout can be requested now. */
export function payoutStatusLine(p: PayoutEligibility, currency: string | null): string {
  if (p.eligible) return `${money(p.availableBalance, currency)} is ready to pay out.`;
  if (p.blockedReason === "PAYOUT_BLOCKED_EVENT_CANCELLED") {
    return "This event was cancelled, so payouts are paused while buyers are refunded. Paid tickets are refunded automatically.";
  }
  if (p.blockedReason === "PAYOUT_BLOCKED_OPEN_DISPUTE") {
    return "A buyer has an open dispute on this event. Payouts resume once Diasporum has resolved it.";
  }
  if (p.blockedReason === "PAYOUT_NOT_YET_ELIGIBLE") {
    return `Payouts open on ${shortDate(p.eligibleAt)} (${p.payoutDelayDays} days after the event).`;
  }
  if (p.blockedReason === "PAYOUT_BELOW_MINIMUM") {
    return p.availableBalance > 0
      ? `The minimum payout is ${money(p.minPayoutAmount, currency)}; ${money(p.availableBalance, currency)} is available.`
      : "Nothing to pay out yet.";
  }
  return "Payouts aren't available yet.";
}

// ── Refunds ─────────────────────────────────────────────────────────────────

const REFUND_LABELS: Record<string, string> = {
  PENDING: "Awaiting your decision",
  APPROVED: "Approved",
  PROCESSING: "Processing",
  PROCESSED: "Refunded",
  REJECTED: "Rejected",
  FAILED: "Failed",
};

export function refundStatusLabel(status: string): string {
  return REFUND_LABELS[status] ?? status;
}

export function refundStatusTone(status: string): StatusTone {
  if (status === "PROCESSED") return "success";
  if (status === "PENDING") return "warning";
  if (status === "FAILED" || status === "REJECTED") return "error";
  return "info";
}

const REFUND_TYPES: Record<string, string> = {
  BUYER_REQUESTED: "Requested by buyer",
  ORGANISER_INITIATED: "Refunded by you",
  EVENT_CANCELLED: "Event cancelled",
  ADMIN_OVERRIDE: "Refunded by Diasporum",
};

export function refundTypeLabel(type: string): string {
  return REFUND_TYPES[type] ?? type;
}

/** Pending requests first (oldest first — first come, first served), then newest. */
export function sortRefunds(refunds: TicketRefund[]): TicketRefund[] {
  return [...refunds].sort((a, b) => {
    const ap = a.status === "PENDING" ? 0 : 1;
    const bp = b.status === "PENDING" ? 0 : 1;
    if (ap !== bp) return ap - bp;
    const diff = Date.parse(a.createdAt) - Date.parse(b.createdAt);
    return ap === 0 ? diff : -diff;
  });
}

// ── Payouts ─────────────────────────────────────────────────────────────────

const PAYOUT_LABELS: Record<string, string> = {
  PENDING: "Requested",
  ON_HOLD: "On hold",
  PROCESSING: "Processing",
  COMPLETED: "Paid",
  FAILED: "Failed",
  CANCELLED: "Cancelled",
};

export function payoutStatusLabel(status: string): string {
  return PAYOUT_LABELS[status] ?? status;
}

export function payoutStatusTone(status: string): StatusTone {
  if (status === "COMPLETED") return "success";
  if (status === "FAILED" || status === "CANCELLED") return "error";
  if (status === "ON_HOLD") return "warning";
  return "info";
}

/** One plain sentence under a payout in the history: where it is and what happens next. */
export function payoutStatusDetail(p: OrganiserPayout): string {
  switch (p.status) {
    case "PENDING":
      return "Waiting for Diasporum to review. We'll send it to your account once it's approved.";
    case "ON_HOLD":
      return "Diasporum is checking this payout before sending it. We'll contact you if we need anything.";
    case "PROCESSING":
      return "Approved. The transfer is being sent to your account.";
    case "COMPLETED":
      return p.completedAt
        ? `Paid on ${shortDate(p.completedAt)}${p.transferReference ? ` (reference ${p.transferReference})` : ""}.`
        : "Paid.";
    case "FAILED":
      return p.failureReason
        ? `The transfer didn't go through: ${p.failureReason}`
        : "The transfer didn't go through. The money is back in your balance.";
    case "CANCELLED":
      return p.failureReason ? `Not approved: ${p.failureReason}` : "Not approved. The money is back in your balance.";
    default:
      return "";
  }
}

export function payoutAccountLabel(a: PayoutAccount): string {
  const tail = a.iban ?? a.accountNumber ?? a.mobileMoneyPhone ?? "";
  const name = a.bankName ?? a.mobileMoneyProvider ?? a.payoutMethod.replace(/_/g, " ").toLowerCase();
  return [name, tail].filter(Boolean).join(" · ");
}

/** The account a payout goes to: verified/pending default first. Rejected accounts can't be used. */
export function pickPayoutAccount(accounts: PayoutAccount[]): PayoutAccount | null {
  const usable = accounts.filter((a) => a.verificationStatus !== "REJECTED");
  return usable.find((a) => a.isDefault) ?? usable[0] ?? null;
}

export function payoutDescription(p: OrganiserPayout): string {
  return `${p.ticketsSoldCount} tickets · requested ${shortDate(p.createdAt)}`;
}

// ── Errors ──────────────────────────────────────────────────────────────────

const SALES_ERROR_MESSAGES: Record<string, string> = {
  NOT_EVENT_ORGANIZER: "Only the event's organisers can see sales. If you manage this through a business account, check that the account is active.",
  EVENT_ENDED: "This event has already ended.",
  REFUND_WINDOW_CLOSED: "The refund window for this event has closed.",
  TICKET_TYPE_NOT_FOUND: "That ticket type no longer exists.",
  REFUND_POLICY_LOCKED: "Tickets have already been sold or are being bought right now, so the refund policy is locked.",
  NOT_EVENT_FINANCE_MANAGER: "Only the event owner (or a business finance manager) can manage money for this event.",
  REFUND_NOT_PENDING: "This refund was already handled.",
  REFUND_REASON_REQUIRED: "Tell the buyer why you're refunding.",
  REFUND_TYPE_INVALID: "That refund type isn't allowed.",
  EVENT_NOT_CANCELLED: "This event isn't cancelled.",
  ORDER_NOT_REFUNDABLE: "This order can't be refunded (it may not be paid, or is already refunded).",
  NO_REFUNDABLE_TICKETS: "No tickets on this order can be refunded — they may be checked in or already refunded.",
  REFUND_ALREADY_REQUESTED: "A refund is already in progress for these tickets.",
  PAYOUT_NOT_YET_ELIGIBLE: "Payouts for this event aren't open yet.",
  PAYOUT_BELOW_MINIMUM: "The available balance is below the minimum payout.",
  PAYOUT_ACCOUNT_NOT_OWNED: "That payout account doesn't belong to this event's organiser.",
  PAYOUT_ACCOUNT_REJECTED: "That payout account was rejected. Use another account.",
  PAYOUT_BLOCKED_EVENT_CANCELLED:
    "This event was cancelled, so payouts are paused while buyers are refunded. Paid tickets are refunded automatically.",
  PAYOUT_BLOCKED_OPEN_DISPUTE: "A buyer has an open dispute on this event, so payouts are paused until it's resolved.",
  PAYOUT_ACCOUNT_NOT_VERIFIED: "This payout account hasn't been verified yet. We'll let you know once it has.",
  IDEMPOTENCY_KEY_REUSED: "Something changed since your last attempt. Please try again.",
  REFUND_NOT_AWAITING_MANUAL_PAYOUT: "This refund is already being handled.",
  REFUND_HANDLED_BY_PROVIDER: "This refund is handled by the payment provider automatically.",
  TICKET_NOT_REFUNDABLE: "One of these tickets can't be refunded (it may already be checked in).",
  TICKET_NOT_FOUND: "One of these tickets couldn't be found.",
  REFUND_NOT_FOUND: "This refund no longer exists.",
  PAYOUT_ENCRYPTION_UNAVAILABLE: "Payouts aren't available right now. Please try again later.",
};

export function salesErrorMessage(err: unknown, fallback = "Something went wrong. Please try again."): string {
  const code = ticketErrorCode(err);
  if (code && SALES_ERROR_MESSAGES[code]) return SALES_ERROR_MESSAGES[code];
  return friendlyTicketMessage(err, fallback);
}
