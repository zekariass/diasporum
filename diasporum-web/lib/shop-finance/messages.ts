/**
 * Friendly messages for the machine codes the shop-finance and payments admin endpoints
 * return (`ResponseStatusException(status, "CODE")`). Some codes carry a currency suffix
 * (`SETTLEMENT_CURRENCY_IN_USE:EUR`); the suffix is split off and passed to the message.
 * No imports: this file is unit-tested directly by Node's test runner.
 */

type Message = string | ((detail: string) => string);

const MESSAGES: Record<string, Message> = {
  // Manual payouts
  SETTLEMENT_REFERENCE_REQUIRED: "Enter the bank or mobile-money reference of the payment (3 to 120 characters).",
  SETTLEMENT_NOTE_TOO_LONG: "The note is too long (1,000 characters at most).",
  REASON_REQUIRED: "Give a reason (at least 5 characters for a failed payout, 10 for an early release).",
  MANUAL_PAYOUT_NOT_FOUND: "That manual payout no longer exists. Reload the queue.",
  MANUAL_PAYOUT_NOT_AWAITING: "Someone already settled this payout. Reload the queue.",
  MANUAL_PAYOUT_DETAILS_NOT_FOUND: "No manual payout details are registered for this account.",
  TRANSFER_NOT_REQUEUEABLE: "This transfer can't be re-queued: its earlier attempt may have reached the seller. Check it in Stripe first.",
  MANUAL_PAYOUT_SELLER_NOT_PAYABLE: "The seller can't be paid right now: their account or shop is suspended.",
  MANUAL_PAYOUT_ACCOUNT_NOT_VERIFIED: "The payee account isn't verified (or has expired). Verify it before paying.",
  MANUAL_PAYOUT_CHARGEBACK_OPEN: "A chargeback on this order is still open. Wait for it to close before paying.",
  MANUAL_PAYOUT_AMOUNT_NOT_DUE: "This amount is no longer owed: the order was refunded or charged back. Reload the queue.",
  PAYOUT_ACCOUNT_NOT_FOUND: "That payout account no longer exists.",
  STATUS_INVALID: "That status is not valid for a payout account.",
  // Early release
  EARNINGS_HELD_CHARGEBACK_OPEN:
    "Earnings are held: a chargeback is open (or its recovery is still held). Decide the chargeback first.",
  EARNINGS_HELD_CASE_OPEN: "Earnings are held: a buyer case or dispute is open. Resolve it first.",
  EARNINGS_HELD_RETURN_OPEN: "Earnings are held: a return is still open. Complete or reject it first.",
  SELLER_ORDER_NOT_FOUND: "No seller order with that ID.",
  // Market settings
  INVALID_TAX_LIABLE_PARTY: "Tax liability must be the platform, the seller, or automatic.",
  INVALID_MARKET_STATUS: "Unknown market status.",
  MARKET_NOT_FOUND: "That market no longer exists.",
  MARKET_CURRENCY_NOT_SETTLEABLE: (cur) =>
    `${cur || "That currency"} can't be offered in this market: no active provider account settles it without FX. Add it to a provider account's settlement currencies first.`,
  // Provider accounts
  SETTLEMENT_CURRENCY_INVALID: "Every settlement currency must be a three-letter code of an active platform currency.",
  SETTLEMENT_CURRENCIES_REQUIRED: "List at least one settlement currency.",
  SETTLEMENT_CURRENCY_IN_USE: (cur) =>
    `${cur || "A currency"} is still collected by an active collection route of this account. Deactivate that route first.`,
  ROUTE_SETTLEMENT_CURRENCY_NOT_SUPPORTED:
    "The provider account doesn't settle that route's currency. Add the currency to the account first.",
  CORRIDOR_REQUIRES_FX: "That corridor would need currency conversion, which the platform does not do.",
  CURRENCY_NOT_SETTLEABLE: (cur) => `${cur || "That currency"} can't be settled by any active provider account without FX.`,
  PROVIDER_ACCOUNT_NOT_FOUND: "That provider account no longer exists.",
  // Payment routes and corridors (activation is refused by database rules; the backend returns the rule's code)
  ROUTE_PROVIDER_ACCOUNT_NOT_ACTIVE:
    "The provider account of this route isn't active. The account must be active before a route can use it, or choose another account.",
  ROUTE_CAPABILITY_NOT_ENABLED:
    "The provider hasn't been verified and enabled for this country, currency and payment method. Enable the matching capability first.",
  COLLECTION_ROUTE_NOT_FOUND: "That collection route no longer exists. Reload the list.",
  PAYOUT_ROUTE_NOT_FOUND: "That payout route no longer exists. Reload the list.",
  CORRIDOR_NOT_FOUND: "That corridor no longer exists. Reload the list.",
  CK_CORRIDOR_ACTIVE_REQUIRES_APPROVAL: "Approve the corridor with a compliance reference before activating it.",
  CK_CORRIDOR_NO_FX:
    "A corridor must settle in the same currency as the purchase: Diasporum does no currency conversion.",
  COMPLIANCE_REFERENCE_REQUIRED: "Enter the compliance reference of the approval (at least 3 characters).",
  CURRENCY_CODE_INVALID: "The currency must be a three-letter code such as GBP.",
  PAYMENT_METHOD_INVALID: "The payment method must be letters, digits and underscores, such as CARD or BANK_TRANSFER.",
  DESTINATION_TYPE_INVALID: "Choose how sellers are paid: connected account, bank account or mobile money.",
  TRANSACTION_CURRENCY_INVALID: "The corridor currency must be a three-letter code such as GBP.",
  PAYMENTS_CONFIGURATION_REJECTED:
    "The payment setup was rejected. A route or corridor with these exact details may already exist, a country or account may not be valid, or a limit is out of range.",
  // Reconciliation / seller orders / transfers
  RECONCILIATION_WINDOW_INVALID: "The end of the window must be after its start.",
  RESOLUTION_NOTE_REQUIRED: "Write a resolution note of at least 10 characters.",
  RECONCILIATION_ITEM_NOT_FOUND: "That item was already resolved or no longer exists.",
  PLATFORM_ADMIN_REQUIRED: "Your account no longer has platform-admin access.",
  MODERATOR_REQUIRED: "Your account no longer has access to this.",
};

/** Splits `CODE:detail` into its parts. */
export function splitCode(code: string): { base: string; detail: string } {
  const i = code.indexOf(":");
  return i < 0 ? { base: code, detail: "" } : { base: code.slice(0, i), detail: code.slice(i + 1) };
}

/** A sentence safe to show an admin for a backend error code; unknown codes fall back to the message + code. */
export function shopFinanceError(code: string, fallbackMessage?: string): string {
  const { base, detail } = splitCode(code);
  const entry = MESSAGES[base];
  if (entry) return typeof entry === "function" ? entry(detail) : entry;
  return fallbackMessage ? `${fallbackMessage} (${code})` : `The request could not be processed (${code}).`;
}
