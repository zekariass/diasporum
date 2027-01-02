import { money } from "./format.ts";
import type { StatusLook } from "./labels.ts";
import type { EventPayoutAccount, EventPayoutRecord, Money, ShopPayout } from "./types.ts";

/** Words for payouts. The amounts all come from the backend. */

const SHOP: Record<string, StatusLook> = {
  BLOCKED: { label: "On hold", tone: "amber" },
  PENDING: { label: "Planned", tone: "grey" },
  PROCESSING: { label: "On its way", tone: "violet" },
  AWAITING_MANUAL_PAYMENT: { label: "Being sent by our team", tone: "violet" },
  PAID: { label: "Paid", tone: "green" },
  PARTIALLY_REVERSED: { label: "Partly taken back", tone: "amber" },
  REVERSED: { label: "Taken back", tone: "red" },
  FAILED: { label: "Didn't go through", tone: "red" },
  CANCELLED: { label: "Cancelled", tone: "grey" },
};

export const shopPayoutStatus = (status: string): StatusLook => SHOP[status] ?? { label: "In progress", tone: "grey" };

const EVENT: Record<string, StatusLook> = {
  PENDING: { label: "Asked for", tone: "amber" },
  ON_HOLD: { label: "On hold", tone: "amber" },
  PROCESSING: { label: "On its way", tone: "violet" },
  COMPLETED: { label: "Paid", tone: "green" },
  FAILED: { label: "Didn't go through", tone: "red" },
  CANCELLED: { label: "Turned down", tone: "red" },
};

export const eventPayoutStatus = ({ status }: Pick<EventPayoutRecord, "status">): StatusLook => EVENT[status] ?? { label: "In progress", tone: "grey" };

export const payoutTitle = (p: Pick<ShopPayout, "sellerOrderNumber" | "kind">) =>
  p.sellerOrderNumber ? `Order ${p.sellerOrderNumber}` : p.kind === "BALANCE_PAYOUT" ? "Rest of your balance" : "Payout";

const REASONS: Record<string, string> = {
  PAYEE_HAS_NO_VERIFIED_PAYOUT_ACCOUNT: "Add a payout account to get this money.",
  NO_ELIGIBLE_PAYOUT_ROUTE: "Your payout account can't receive this currency. Add another one.",
  NO_SETTLEMENT_FUNDING_ROUTE: "This payout isn't possible yet. Our team knows about it.",
  PAYMENT_HAS_NO_COLLECTION_ROUTE: "Our team has to look at this payout first.",
  ACCOUNT_PENDING_VERIFICATION: "Your payout account is still being checked.",
  ACCOUNT_RESTRICTED: "The payment company needs more details from you. Finish them under Payout accounts.",
  ACCOUNT_SUSPENDED: "Your payout account is suspended. Contact support.",
  ACCOUNT_EXPIRED: "Your payout account is out of date. Add it again.",
  ACCOUNT_REJECTED: "This payout account was turned down. Add another one.",
  PROVIDER_UNAVAILABLE: "The payment company can't be reached right now.",
  SELLER_NOT_ACTIVE: "Payouts wait while your seller account is being checked.",
};

/** Codes can carry a detail after a colon. Null for one without words of its own. */
export const payoutReason = (code: string | null): string | null => REASONS[code?.split(":", 1)[0] ?? ""] ?? null;

/** What a payout's status means for the seller, or null when the status says it all. */
export function payoutDetail(p: ShopPayout): string | null {
  switch (p.status) {
    case "BLOCKED": return payoutReason(p.reason) ?? "This money can't be paid out yet. Check your payout accounts.";
    case "AWAITING_MANUAL_PAYMENT": return "Our team sends this one by hand. You hear from us when it is paid.";
    case "PARTIALLY_REVERSED": return `${money(p.reversed)} of it was taken back for a refund or a disputed payment.`;
    case "REVERSED": return "It was taken back for a refund or a disputed payment.";
    case "FAILED": return "The money is safe in your balance and will be paid again. Check your payout accounts.";
    case "CANCELLED": return "Anything still owed to you comes with a later payout.";
    default: return null;
  }
}

export interface Line {
  label: string;
  amount: Money;
  less: boolean;
}

/** How what the buyer paid becomes the payout. Lines of nothing are left out. */
export function breakdownLines({ breakdown, amount }: ShopPayout): Line[] {
  if (!breakdown) return [];
  const line = (label: string, a: Money, less = false): Line => ({ label, amount: a, less });
  return [
    line("The buyer paid", breakdown.orderTotal),
    line("Dyaspor's fee", breakdown.commission, true),
    line("Tax paid by Dyaspor", { ...breakdown.orderTotal, amountMinor: breakdown.platformTaxMinor }, true),
    line("Refunds and other changes", breakdown.deductions, true),
    line("This payout", amount),
  ].filter((l) => !l.less || l.amount.amountMinor > 0);
}

/** "Bank of Example, ••1234": how the person tells their accounts apart. The backend masks the numbers. */
export function accountLabel(a: EventPayoutAccount): string {
  const number = a.iban ?? a.accountNumber ?? a.mobileMoneyPhone;
  const parts = [a.bankName ?? a.mobileMoneyProvider ?? (number && a.payoutMethod === "BANK_ACCOUNT" ? "Bank account" : null), number].filter(Boolean);
  return parts.length > 0 ? parts.join(", ") : a.accountHolderName ?? "Payout account";
}
