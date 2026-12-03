/**
 * Display labels for payment/payout codes returned by the backend.
 *
 * Presentation only: the backend decides which methods, providers and countries are available.
 * Nothing here filters, hides or enables an option — an unknown code is shown in a readable
 * title-cased form instead of being dropped.
 */

const METHOD_LABELS: Record<string, string> = {
  CARD: "Card",
  APPLE_PAY: "Apple Pay",
  GOOGLE_PAY: "Google Pay",
  BANK_TRANSFER: "Bank transfer",
  MOBILE_MONEY: "Mobile money",
  MPESA: "M-Pesa",
  TELEBIRR: "telebirr",
};

const DESTINATION_LABELS: Record<string, string> = {
  CONNECTED_ACCOUNT: "Payout account",
  BANK_ACCOUNT: "Bank account",
  MOBILE_MONEY: "Mobile money wallet",
};

const REASON_MESSAGES: Record<string, string> = {
  NO_COLLECTION_ROUTE: "No payment method is available for this order in your country yet.",
  CROSS_BORDER_CORRIDOR_NOT_APPROVED: "One of these sellers can't sell into your country yet.",
  PAYEE_HAS_NO_VERIFIED_PAYOUT_ACCOUNT: "One of these sellers hasn't finished setting up payouts.",
  NO_ELIGIBLE_PAYOUT_ROUTE: "One of these sellers can't receive payouts for this order.",
  NO_SETTLEMENT_FUNDING_ROUTE: "Payments for this combination of sellers aren't supported yet.",
  PAYEE_PAYOUT_NOT_AVAILABLE: "One of these sellers can't receive payouts for this order.",
  PAYEE_PAYOUT_COUNTRY_UNKNOWN: "One of these sellers can't receive payouts for this order.",
};

const PAYOUT_REASON_MESSAGES: Record<string, string> = {
  PAYEE_HAS_NO_VERIFIED_PAYOUT_ACCOUNT: "Add and verify a payout account to receive these earnings.",
  NO_ELIGIBLE_PAYOUT_ROUTE: "Your payout account can't receive this currency. Add an eligible account.",
  NO_SETTLEMENT_FUNDING_ROUTE: "This payout isn't supported yet. Our team has been notified.",
  PAYMENT_HAS_NO_COLLECTION_ROUTE: "This payout needs review by our team.",
  ACCOUNT_PENDING_VERIFICATION: "Waiting for verification.",
  ACCOUNT_RESTRICTED: "The provider needs more information.",
  ACCOUNT_SUSPENDED: "Suspended — contact support.",
  ACCOUNT_EXPIRED: "Expired — please reconnect.",
  ACCOUNT_REJECTED: "Rejected by the provider.",
  PROVIDER_UNAVAILABLE: "This provider is temporarily unavailable.",
};

export function titleCase(code: string): string {
  return code
    .toLowerCase()
    .split(/[_\s]+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

export function paymentMethodLabel(code: string): string {
  return METHOD_LABELS[code] ?? titleCase(code);
}

export function payoutDestinationLabel(code: string): string {
  return DESTINATION_LABELS[code] ?? titleCase(code);
}

/** "PAYMENT_UNAVAILABLE:REASON" (quote blocking issue) → buyer-facing sentence; other issues unchanged. */
export function checkoutIssueMessage(issue: string): string {
  const [prefix, reason] = issue.split(":", 2);
  if (prefix === "PAYMENT_UNAVAILABLE" && reason) {
    return REASON_MESSAGES[reason] ?? "Payment isn't available for this order yet.";
  }
  return issue;
}

/** Blocked-payout / ineligible-account reason → seller-facing sentence. */
export function payoutReasonMessage(reason: string | null | undefined): string {
  if (!reason) return "";
  const base = reason.split(":", 1)[0];
  if (base === "PAYOUT_RAIL_NOT_IMPLEMENTED") return "This payout method isn't supported yet.";
  return PAYOUT_REASON_MESSAGES[base] ?? titleCase(base);
}
