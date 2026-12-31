/**
 * Helpers for the manual payment proof queue. No imports: unit-tested directly by Node's
 * test runner.
 */

export const PROOF_REJECTION_MAX = 500;

/** What a manual payment buys, for the admin reviewing the transfer. */
export function purposeLabel(purpose: string | null | undefined): string {
  switch (purpose) {
    case "AD_DEPOSIT":
      return "Ad campaign funds";
    case "SUBSCRIPTION":
    case null:
    case undefined:
      return "Premium subscription";
    default:
      return purpose.charAt(0) + purpose.slice(1).toLowerCase().replace(/_/g, " ");
  }
}

/** Formats a major-unit amount (the backend's BigDecimal) in its currency. */
export function formatMajor(amount: number | null | undefined, currencyCode: string | null | undefined): string {
  if (amount === null || amount === undefined || !currencyCode) return "—";
  try {
    return new Intl.NumberFormat("en-GB", { style: "currency", currency: currencyCode }).format(amount);
  } catch {
    return `${amount} ${currencyCode}`;
  }
}

/** What the automatic check found, for the admin deciding on the transfer. */
export function checkSummary(status: string | null, detail: string | null): { tone: "neutral" | "success" | "warning" | "danger"; text: string } {
  switch (status) {
    case "VERIFIED":
      return { tone: "success", text: "Matches the bank's receipt" };
    case "NOT_FOUND":
      return { tone: "warning", text: detail ?? "The bank has no receipt with this reference." };
    case "MISMATCH":
    case "REFERENCE_USED":
      return { tone: "danger", text: detail ?? "The receipt doesn't match this payment." };
    case "UNCLEAR":
    case "UNAVAILABLE":
      return { tone: "warning", text: detail ?? "The check gave no clear answer." };
    default:
      return { tone: "neutral", text: "Not checked automatically" };
  }
}

const MESSAGES: Record<string, string> = {
  BILLING_PROOF_NOT_FOUND: "That proof no longer exists. Reload the queue.",
  BILLING_PROOF_NOT_PENDING: "Someone already reviewed this proof. Reload the queue.",
  BILLING_PROOF_REJECTION_REASON_REQUIRED: "Give the member a reason for the rejection.",
  BILLING_PAYMENT_NOT_FOUND: "The payment behind this proof no longer exists.",
  BILLING_PROOF_REFERENCE_USED: "This receipt already paid for something else. Reject the proof and ask for a new transfer.",
  BILLING_PROOF_REFERENCE_UNREADABLE: "This link doesn't show the bank's reference, so the same transfer could be used twice. Reject the proof and ask the member for the FT number on the receipt.",
  BILLING_PAYMENT_NOT_PENDING: "This payment is no longer waiting for verification.",
  PLATFORM_ADMIN_REQUIRED: "Your account no longer has platform-admin access.",
};

/** Friendly copy for an admin billing error code; unknown codes keep the code for support. */
export function proofError(code: string, message: string): string {
  return MESSAGES[code] ?? `${message} (${code})`;
}

export type Checked = { ok: true; value: string } | { ok: false; error: string };

export function checkRejection(reason: string): Checked {
  const value = reason.trim();
  if (value.length < 5) return { ok: false, error: "Give the member a reason of at least 5 characters." };
  if (value.length > PROOF_REJECTION_MAX) {
    return { ok: false, error: `Keep the reason under ${PROOF_REJECTION_MAX} characters.` };
  }
  return { ok: true, value };
}
