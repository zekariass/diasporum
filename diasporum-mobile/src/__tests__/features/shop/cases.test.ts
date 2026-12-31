import { ApiError } from "@/core/api/api-error";
import {
  buildCaseResponse,
  buildOpenCaseInput,
  canRespondToCase,
  canWithdrawCase,
  caseErrorMessage,
  caseReasonLabel,
  caseResolutionLabel,
  isCaseResponseOverdue,
  MAX_CASE_TEXT,
  orderCaseAction,
} from "@/features/shop/utils/cases";
import type { BuyerCaseView } from "@/features/shop/types/shop-types";

const money = { amountMinor: 2500, currencyCode: "GBP", exponent: 2 };
function buyerCase(overrides: Partial<BuyerCaseView> = {}): BuyerCaseView {
  return {
    id: "case-1", orderId: "o-1", sellerOrderId: "so-1", sellerOrderNumber: "SO-1", shopId: "shop-1",
    shopName: "Shop", reasonCode: "DAMAGED", buyerStatement: "Broken", sellerResponse: null,
    sellerRespondedAt: null, sellerResponseDueAt: "2026-11-20T10:00:00Z", status: "NEEDS_RESPONSE",
    resolution: null, resolutionNote: null, refunded: null, disputedAmount: money,
    createdAt: "2026-11-17T10:00:00Z", resolvedAt: null, ...overrides,
  };
}
function apiError(backendCode: string, httpStatus = 409) {
  return ApiError.fromHttpResponse(httpStatus, { code: backendCode, message: backendCode });
}

describe("caseErrorMessage", () => {
  it.each([
    "CASE_ALREADY_OPEN", "CASE_WINDOW_CLOSED", "CASE_NOT_ALLOWED_FOR_ORDER", "CASE_ALREADY_DECIDED",
    "CASE_LIMIT_REACHED", "CASE_NOT_OPEN", "CASE_NOT_AWAITING_RESPONSE", "INVALID_CASE_REASON",
    "INVALID_CASE_STATEMENT",
  ])("maps %s to friendly copy, never the raw code", (code) => {
    const message = caseErrorMessage(apiError(code));
    expect(message).not.toContain(code);
    expect(message.length).toBeGreaterThan(10);
  });

  it("explains an already open case", () => {
    expect(caseErrorMessage(apiError("CASE_ALREADY_OPEN"))).toBe("You already have an open case for this order.");
  });

  it("falls back to the ApiError user message for unknown codes", () => {
    const error = apiError("SOMETHING_ELSE", 500);
    expect(caseErrorMessage(error)).toBe(error.userMessage);
  });

  it("uses the fallback for non-API errors", () => {
    expect(caseErrorMessage(new Error("boom"), "Could not load.")).toBe("Could not load.");
  });
});

describe("case action visibility", () => {
  it("shows 'view' for an open case even when a new one could be opened", () => {
    expect(orderCaseAction({ canOpenCase: true, openCaseId: "case-9" })).toEqual({ kind: "view", caseId: "case-9" });
  });

  it("shows 'open' only when the backend allows it", () => {
    expect(orderCaseAction({ canOpenCase: true, openCaseId: null })).toEqual({ kind: "open" });
    expect(orderCaseAction({ canOpenCase: false, openCaseId: null })).toBeNull();
  });

  it("lets the buyer withdraw only while the case is open", () => {
    expect(canWithdrawCase(buyerCase())).toBe(true);
    expect(canWithdrawCase(buyerCase({ status: "UNDER_REVIEW" }))).toBe(true);
    expect(canWithdrawCase(buyerCase({ status: "CLOSED", resolution: "WITHDRAWN" }))).toBe(false);
  });

  it("lets the seller respond once, only while NEEDS_RESPONSE", () => {
    expect(canRespondToCase(buyerCase())).toBe(true);
    expect(canRespondToCase(buyerCase({ sellerResponse: "Sent it" }))).toBe(false);
    expect(canRespondToCase(buyerCase({ status: "UNDER_REVIEW" }))).toBe(false);
    expect(canRespondToCase(buyerCase({ status: "CLOSED" }))).toBe(false);
  });

  it("flags an overdue seller response", () => {
    const item = buyerCase();
    expect(isCaseResponseOverdue(item, new Date("2026-11-19T00:00:00Z"))).toBe(false);
    expect(isCaseResponseOverdue(item, new Date("2026-11-21T00:00:00Z"))).toBe(true);
    expect(isCaseResponseOverdue(buyerCase({ status: "UNDER_REVIEW" }), new Date("2026-12-01T00:00:00Z"))).toBe(false);
  });
});

describe("case payloads", () => {
  it("builds the open-case body with a trimmed statement", () => {
    expect(buildOpenCaseInput("NOT_RECEIVED", "  never arrived ")).toEqual({
      reasonCode: "NOT_RECEIVED", statement: "never arrived",
    });
  });

  it("rejects a missing/unknown reason, blank or overlong statement", () => {
    expect(buildOpenCaseInput(null, "text")).toBeNull();
    expect(buildOpenCaseInput("CHANGED_MIND", "text")).toBeNull();
    expect(buildOpenCaseInput("OTHER", "   ")).toBeNull();
    expect(buildOpenCaseInput("OTHER", "x".repeat(MAX_CASE_TEXT + 1))).toBeNull();
    expect(buildOpenCaseInput("OTHER", "x".repeat(MAX_CASE_TEXT))).not.toBeNull();
  });

  it("trims the seller response and rejects blank/overlong text", () => {
    expect(buildCaseResponse("  tracking attached ")).toBe("tracking attached");
    expect(buildCaseResponse("  ")).toBeNull();
    expect(buildCaseResponse("x".repeat(MAX_CASE_TEXT + 1))).toBeNull();
  });
});

describe("case labels", () => {
  it("labels reasons and resolutions", () => {
    expect(caseReasonLabel("RETURN_REFUSED")).toBe("Return refused");
    expect(caseReasonLabel("SOMETHING_NEW")).toBe("something new");
    expect(caseResolutionLabel("REFUNDED")).toBe("Resolved with a refund");
    expect(caseResolutionLabel("WITHDRAWN")).toBe("Withdrawn");
    expect(caseResolutionLabel(null)).toBe("");
  });
});
