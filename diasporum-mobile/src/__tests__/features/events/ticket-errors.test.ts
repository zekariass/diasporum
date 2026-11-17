/**
 * Ticketing error mapping — backend codes (ApiError.backendCode) become
 * friendly copy; raw codes never reach the UI.
 */
import { ApiError } from "@/core/api/api-error";
import {
  TICKET_ERROR_MESSAGES,
  friendlyTicketMessage,
  ticketErrorCode,
  ticketErrorMessage,
} from "@/features/events/utils/ticket-errors";

function backendError(code: string, httpStatus = 409) {
  return new ApiError({ code: "UNKNOWN", httpStatus, message: code, backendCode: code });
}

describe("ticket error mapping", () => {
  it.each(Object.keys(TICKET_ERROR_MESSAGES))("maps %s to friendly copy", (code) => {
    const message = friendlyTicketMessage(backendError(code));
    expect(message).toBe(TICKET_ERROR_MESSAGES[code]);
    expect(message).not.toContain(code);
  });

  it("covers the codes the buyer flow depends on", () => {
    for (const code of [
      "TICKETS_SOLD_OUT",
      "REFUND_NOT_ALLOWED",
      "REFUND_WINDOW_CLOSED",
      "RESERVATION_EXPIRED",
      "PROMO_CODE_INVALID",
      "PAYMENT_PROVIDER_UNAVAILABLE",
      "IDEMPOTENCY_KEY_REUSED",
    ]) {
      expect(TICKET_ERROR_MESSAGES[code]).toBeTruthy();
    }
  });

  it("falls back to the message when backendCode is absent", () => {
    const err = new ApiError({ code: "UNKNOWN", httpStatus: 409, message: "TICKETS_SOLD_OUT" });
    expect(ticketErrorMessage(err)).toBe(TICKET_ERROR_MESSAGES.TICKETS_SOLD_OUT);
  });

  it("uses network copy for connectivity failures", () => {
    expect(friendlyTicketMessage(ApiError.networkError(new Error("offline")))).toMatch(
      /Can't reach the server/,
    );
  });

  it("returns userMessage for unmapped API errors and the fallback otherwise", () => {
    const unmapped = new ApiError({
      code: "SERVER_ERROR",
      httpStatus: 500,
      message: "INTERNAL_ERROR",
      backendCode: "INTERNAL_ERROR",
    });
    expect(ticketErrorMessage(unmapped)).toBeNull();
    expect(friendlyTicketMessage(unmapped)).toBe(unmapped.userMessage);
    expect(friendlyTicketMessage(new Error("boom"), "fallback")).toBe("fallback");
    expect(ticketErrorMessage("nope")).toBeNull();
  });

  it("exposes the raw backend code for flow decisions", () => {
    expect(ticketErrorCode(backendError("RESERVATION_EXPIRED"))).toBe("RESERVATION_EXPIRED");
    expect(ticketErrorCode(new Error("x"))).toBeNull();
  });
});
