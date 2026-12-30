/**
 * Messages for the codes `TicketingAdminController` returns. No imports beyond erased types:
 * unit-tested directly by Node's test runner.
 */
import type { MessageTable } from "../console/messages.ts";

export const TICKETING_MESSAGES: MessageTable = {
  // Fee rules
  TICKET_FEE_CURRENCY_INVALID: "The currency must be a three-letter code such as GBP.",
  TICKET_FEE_COMMISSION_INVALID: "The commission must be between 0% and 50%.",
  TICKET_FEE_FIXED_FEE_INVALID: "The fixed fee can't be negative.",
  TICKET_FEE_MODEL_INVALID: "Choose who pays the fee: the buyer, the organiser, or a split.",
  TICKET_FEE_SPLIT_INVALID: "A split fee needs the organiser's share (0% to 100%); the other models must not have one.",
  TICKET_FEE_MIN_PAYOUT_INVALID: "The minimum payout can't be negative.",
  TICKET_FEE_PAYOUT_DELAY_INVALID: "The payout delay must be 0 to 90 days.",
  TICKET_FEE_CATEGORY_COUNTRY_MISMATCH: "That event category belongs to another country. Pick one of this market's categories or a global one.",
  TICKET_FEE_RULE_NOT_FOUND: "That fee rule no longer exists. Reload the list.",
  COUNTRY_NOT_FOUND: "That country no longer exists.",
  EVENT_CATEGORY_NOT_FOUND: "That event category no longer exists.",
  // Payouts
  PAYOUT_NOT_FOUND: "That payout no longer exists. Reload the queue.",
  PAYOUT_STATE_INVALID: "The payout is no longer in a state that allows this; someone may have acted on it already. Reload the queue.",
  PAYOUT_ACCOUNT_NOT_VERIFIED: "The organiser's payout account isn't verified. Verify it under Payout accounts first.",
  PAYOUT_BLOCKED_EVENT_CANCELLED: "The event was cancelled and some tickets aren't refunded yet. Settle the refunds first.",
  PAYOUT_BLOCKED_OPEN_DISPUTE: "A payment dispute is open on this event. Wait until it is resolved.",
  PAYOUT_INSUFFICIENT_BALANCE: "The event's balance no longer covers this payout (refunds came in since it was requested). Mark it failed or cancel it.",
  FAILURE_REASON_REQUIRED: "Give a reason; the organiser is told.",
  // Payout accounts
  PAYOUT_ACCOUNT_NOT_FOUND: "That payout account no longer exists.",
  // Refunds
  MANUAL_REFUND_REFERENCE_REQUIRED: "Enter the reference of the transfer to the buyer (up to 200 characters).",
  REFUND_NOT_AWAITING_MANUAL_PAYOUT: "This refund is no longer waiting to be paid by hand. Reload the queue.",
  REFUND_HANDLED_BY_PROVIDER: "This refund is paid by the payment provider, not by hand.",
  REFUND_REASON_REQUIRED: "Give a reason of up to 2,000 characters.",
  REFUND_ALREADY_REQUESTED: "A refund is already open for one of these tickets.",
  ORDER_NOT_FOUND: "No ticket order with that ID.",
  ORDER_NOT_REFUNDABLE: "That order isn't paid, so there is nothing to refund.",
  NO_REFUNDABLE_TICKETS: "The order has no tickets left that can be refunded (they are voided or already refunded).",
  TICKET_NOT_FOUND: "One of the ticket IDs isn't part of that order.",
  TICKET_NOT_REFUNDABLE: "One of the tickets can't be refunded any more (it is voided or already refunded).",
};
