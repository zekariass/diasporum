/**
 * Platform-admin ticketing — pure helpers: which payout transitions each
 * status allows (mirrors OrganiserPayoutService's guarded UPDATEs), account
 * detail lines for verifying / transferring, and friendly error copy.
 */

import type { ManualRefund, OrganiserPayout, PayoutAccount } from "../types/ticket-types";
import { friendlyTicketMessage, ticketErrorCode } from "./ticket-errors";

export type PayoutAction = "approve" | "hold" | "release" | "complete" | "reject" | "fail";

/**
 * PENDING → approve / hold / reject; ON_HOLD → approve / release / reject;
 * PROCESSING (approved) → complete / fail. Completing needs an approval
 * first (a database CHECK), so it isn't offered before PROCESSING.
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

export const ACTION_LABELS: Record<PayoutAction, string> = {
  approve: "Approve",
  hold: "Hold",
  release: "Release hold",
  complete: "Mark as paid",
  reject: "Reject",
  fail: "Mark as failed",
};

export const PAYOUT_FILTERS: { key: string; label: string; status?: string }[] = [
  { key: "open", label: "Open" },
  { key: "completed", label: "Paid", status: "COMPLETED" },
  { key: "failed", label: "Failed", status: "FAILED" },
  { key: "cancelled", label: "Rejected", status: "CANCELLED" },
];

export const ACCOUNT_FILTERS: { key: string; label: string; status?: string }[] = [
  { key: "pending", label: "To verify", status: "PENDING" },
  { key: "verified", label: "Verified", status: "VERIFIED" },
  { key: "rejected", label: "Rejected", status: "REJECTED" },
];

function human(key: string): string {
  const words = key.replace(/_/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Every detail an admin needs to check or pay into an account, as label/value rows. */
export function accountDetailRows(a: PayoutAccount): [string, string][] {
  const rows: [string, string][] = [];
  const push = (label: string, value: string | null | undefined) => {
    if (value) rows.push([label, value]);
  };
  push("Account holder", a.accountHolderName);
  push("Method", human(a.payoutMethod.toLowerCase()));
  push("Currency", a.currencyCode);
  push("Bank", a.bankName);
  push("IBAN", a.iban);
  push("Account number", a.accountNumber);
  push("Provider", a.mobileMoneyProvider);
  push("Phone", a.mobileMoneyPhone);
  Object.entries(a.bankDetails ?? {}).forEach(([k, v]) => push(human(k), v));
  Object.entries(a.otherDetails ?? {}).forEach(([k, v]) => push(k === "details" ? "Details" : human(k), v));
  return rows;
}

export function payoutBreakdown(p: OrganiserPayout): string {
  return `${p.ticketsSoldCount} tickets sold · ${p.ticketsRefundedCount} refunded`;
}

/** Why this refund has to be paid by hand. */
export function manualRefundReason(r: Pick<ManualRefund, "providerFailedAt">): string {
  return r.providerFailedAt
    ? "The buyer's bank returned this refund, so the money is back with Diasporum."
    : "This payment provider can't send refunds.";
}

const ADMIN_ERROR_MESSAGES: Record<string, string> = {
  PLATFORM_ADMIN_REQUIRED: "Only Diasporum admins can do this.",
  PAYOUT_ACCOUNT_NOT_VERIFIED: "Verify the payout account before approving or paying this payout.",
  PAYOUT_INSUFFICIENT_BALANCE: "The event's balance no longer covers this payout (refunds came in). Reject it so the organiser can request again.",
  PAYOUT_BLOCKED_EVENT_CANCELLED:
    "This event was cancelled and buyers are still owed refunds, so this payout can't be approved yet. Reject it, or wait for the refunds to finish.",
  PAYOUT_BLOCKED_OPEN_DISPUTE: "A buyer has an open dispute on this event. Resolve the dispute before approving this payout.",
  PAYOUT_STATE_INVALID: "This payout changed in the meantime. Refresh and try again.",
  FAILURE_REASON_REQUIRED: "Add a reason — the organiser will see it.",
  PAYOUT_NOT_FOUND: "This payout no longer exists.",
  REFUND_NOT_AWAITING_MANUAL_PAYOUT: "This refund was already settled. Refresh to see the current list.",
  MANUAL_REFUND_REFERENCE_REQUIRED: "Add the transfer reference.",
  PAYOUT_ACCOUNT_NOT_FOUND: "This payout account no longer exists.",
  PAYOUT_ENCRYPTION_UNAVAILABLE: "Account details can't be decrypted right now. Check the payout encryption key.",
};

export function adminErrorMessage(err: unknown, fallback = "Something went wrong. Please try again."): string {
  const code = ticketErrorCode(err);
  if (code && ADMIN_ERROR_MESSAGES[code]) return ADMIN_ERROR_MESSAGES[code];
  return friendlyTicketMessage(err, fallback);
}
