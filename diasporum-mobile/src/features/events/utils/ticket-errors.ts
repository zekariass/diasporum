/**
 * Friendly copy for the machine-readable codes the ticketing backend throws
 * (ResponseStatusException reasons; backend sets `code === message`). Same
 * pattern as feed `friendlyTargetModeMessage` / billing
 * `friendlyBillingMessage`: key off `ApiError.backendCode` and never show a
 * raw code to the user.
 */
import { ApiError } from "@/core/api/api-error";

export const TICKET_ERROR_MESSAGES: Record<string, string> = {
  // reserve
  TICKETS_SOLD_OUT: "Sorry, there aren't enough tickets left for that. Try a smaller quantity or another ticket type.",
  TICKET_SALES_CLOSED: "Sales for this ticket type aren't open right now.",
  MAX_PER_ORDER_EXCEEDED: "That's more than the per-order limit for this ticket type.",
  TICKET_QUANTITY_INVALID: "Choose at least one ticket.",
  TICKET_HOLD_LIMIT_REACHED: "You already have the most tickets of this type that one person can hold. Finish or cancel your open order first.",
  TOO_MANY_UNPAID_ORDERS: "You have unpaid orders for this event. Finish or cancel one in My orders, then try again.",
  EVENT_ENDED: "This event has ended, so tickets are no longer on sale.",
  FREE_TICKET_LIMIT_REACHED: "You already have the most free tickets one person can take for this event.",
  EVENT_ALREADY_STARTED: "This event has already started.",
  TICKET_TYPE_NOT_FOUND: "This ticket type is no longer available.",
  EVENT_NOT_TICKETED: "Tickets aren't on sale for this event.",
  EVENT_NOT_PUBLISHED: "This event isn't published yet.",
  EVENT_CANCELLED: "This event has been cancelled.",
  EVENT_NOT_FOUND: "This event is no longer available.",
  // hold + order
  RESERVATION_EXPIRED: "Your ticket hold expired. Please pick your tickets again.",
  RESERVATION_IN_CHECKOUT: "These tickets are already in checkout. Open My orders to continue.",
  RESERVATION_NOT_FOUND: "Your ticket hold couldn't be found. Please pick your tickets again.",
  IDEMPOTENCY_KEY_REUSED: "Something changed since your last attempt. Please try again.",
  IDEMPOTENCY_KEY_REQUIRED: "Something went wrong preparing your order. Please try again.",
  // promo
  PROMO_CODE_INVALID: "That promo code isn't valid.",
  PROMO_CODE_NOT_APPLICABLE: "That promo code doesn't apply to this ticket type.",
  PROMO_CODE_EXHAUSTED: "That promo code has been fully used.",
  PROMO_USER_LIMIT_REACHED: "You've already used that promo code the maximum number of times.",
  // payment provider
  PAYMENT_PROVIDER_UNAVAILABLE: "Card payments aren't available right now. Please try again later.",
  PAYMENT_PROVIDER_ERROR: "The payment provider couldn't process this. Please try again.",
  PROVIDER_UNREACHABLE: "We couldn't reach the payment provider. Please try again.",
  TICKET_FEE_SPLIT_UNCONFIGURED: "Ticket sales aren't fully set up for this event yet.",
  TICKET_FEES_NOT_CONFIGURED: "Ticket sales aren't fully set up for this event yet.",
  TICKET_CURRENCY_NOT_SUPPORTED: "Paid tickets for this event aren't available right now.",
  PAYMENT_AMOUNT_MISMATCH: "We couldn't confirm that payment automatically. If you were charged, check My orders in a moment or contact support.",
  // cancel
  ORDER_NOT_CANCELLABLE: "This order can no longer be cancelled.",
  ORDER_ALREADY_PAID: "This order was already paid — your tickets are in your wallet.",
  PAYMENT_IN_PROGRESS: "Your payment is still processing. Please check again in a moment.",
  ORDER_NOT_FOUND: "This order couldn't be found.",
  // refunds
  REFUND_NOT_ALLOWED: "This event doesn't offer refunds.",
  REFUND_HANDLED_BY_PROVIDER: "This refund is being handled by the payment provider.",
  REFUND_WINDOW_CLOSED: "The refund window for this event has closed.",
  REFUND_REASON_REQUIRED: "Please tell the organiser why you're requesting a refund.",
  ORDER_NOT_REFUNDABLE: "This order can't be refunded.",
  TICKET_NOT_REFUNDABLE: "One of these tickets can't be refunded (it may already be checked in).",
  REFUND_ALREADY_REQUESTED: "A refund has already been requested for these tickets.",
  NO_REFUNDABLE_TICKETS: "There are no tickets on this order that can be refunded.",
  TICKET_NOT_FOUND: "One of these tickets couldn't be found.",
};

/** Mapped friendly message, or null when the error isn't a known ticketing code. */
export function ticketErrorMessage(err: unknown): string | null {
  if (!ApiError.isApiError(err)) return null;
  const key = err.backendCode ?? err.message;
  if (!key) return null;
  return TICKET_ERROR_MESSAGES[key] ?? null;
}

/** Always returns displayable copy: mapped code → network copy → userMessage → fallback. */
export function friendlyTicketMessage(
  err: unknown,
  fallback = "Something went wrong. Please try again.",
): string {
  const mapped = ticketErrorMessage(err);
  if (mapped) return mapped;
  if (ApiError.isApiError(err)) {
    if (err.isNetworkError) {
      return "Can't reach the server. Check your connection and try again.";
    }
    return err.userMessage || fallback;
  }
  return fallback;
}

export function ticketErrorCode(err: unknown): string | null {
  return ApiError.isApiError(err) ? (err.backendCode ?? null) : null;
}
