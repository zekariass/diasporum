/**
 * Buyer-case helpers (a buyer escalates a problem with one seller order to the
 * marketplace) — pure functions so the payloads, action visibility and error
 * copy can be unit tested independently of the screens.
 */
import { ApiError } from "@/core/api/api-error";
import type {
  BuyerCaseView,
  CaseReasonCode,
  OpenCaseInput,
  SellerOrderView,
} from "../types/shop-types";

/** Mirrors BuyerCaseService.REASONS. */
export const CASE_REASONS: readonly { code: CaseReasonCode; label: string; hint: string }[] = [
  { code: "NOT_RECEIVED", label: "Item not received", hint: "Nothing arrived, or tracking stopped." },
  { code: "NOT_AS_DESCRIBED", label: "Not as described", hint: "It differs from the listing." },
  { code: "DAMAGED", label: "Arrived damaged", hint: "The item or packaging was damaged." },
  { code: "RETURN_REFUSED", label: "Return refused", hint: "The seller won't accept a return." },
  { code: "OTHER", label: "Something else", hint: "Any other problem with this order." },
];

/** Backend limit for the buyer statement and the seller response. */
export const MAX_CASE_TEXT = 5000;

const RESOLUTION_LABELS: Record<string, string> = {
  REFUNDED: "Resolved with a refund",
  DECLINED: "Closed without a refund",
  WITHDRAWN: "Withdrawn",
};

/** Machine codes from BuyerCaseService → friendly copy. */
const CASE_ERROR_MESSAGES: Record<string, string> = {
  CASE_ALREADY_OPEN: "You already have an open case for this order.",
  CASE_WINDOW_CLOSED: "It's too late to open a case for this order — cases can be opened for 30 days after delivery.",
  CASE_NOT_ALLOWED_FOR_ORDER: "A case can't be opened for this order (it may be cancelled or already refunded).",
  CASE_ALREADY_DECIDED: "A case for this order has already been reviewed and closed, so another one can't be opened.",
  CASE_LIMIT_REACHED: "You've withdrawn two cases for this order, so another one can't be opened.",
  ORDER_NOT_PAID: "This order hasn't been paid, so there's nothing to open a case about.",
  CASE_NOT_OPEN: "This case is already closed.",
  CASE_NOT_AWAITING_RESPONSE: "This case is no longer waiting for a response from you.",
  CASE_NOT_FOUND: "This case could not be found.",
  INVALID_CASE_REASON: "Choose a reason for your case.",
  INVALID_CASE_STATEMENT: "Describe the problem (up to 5,000 characters).",
  INVALID_CASE_RESPONSE: "Write a response (up to 5,000 characters).",
};

export function caseErrorMessage(cause: unknown, fallback = "Try again."): string {
  if (ApiError.isApiError(cause)) {
    const mapped = cause.backendCode ? CASE_ERROR_MESSAGES[cause.backendCode] : undefined;
    return mapped ?? cause.userMessage;
  }
  return fallback;
}

export function caseReasonLabel(code: string | null | undefined): string {
  if (!code) return "";
  return CASE_REASONS.find((r) => r.code === code)?.label
    ?? code.replaceAll("_", " ").toLowerCase();
}

export function caseResolutionLabel(resolution: string | null | undefined): string {
  if (!resolution) return "";
  return RESOLUTION_LABELS[resolution] ?? resolution.replaceAll("_", " ").toLowerCase();
}

export function isCaseOpen(c: Pick<BuyerCaseView, "status">): boolean {
  return c.status !== "CLOSED";
}

/** The buyer may withdraw while the case is still open. */
export function canWithdrawCase(c: Pick<BuyerCaseView, "status">): boolean {
  return isCaseOpen(c);
}

/** The seller answers once, only while the case is waiting for them. */
export function canRespondToCase(c: Pick<BuyerCaseView, "status" | "sellerResponse">): boolean {
  return c.status === "NEEDS_RESPONSE" && !c.sellerResponse;
}

export function isCaseResponseOverdue(
  c: Pick<BuyerCaseView, "status" | "sellerResponse" | "sellerResponseDueAt">,
  now: Date = new Date(),
): boolean {
  if (!canRespondToCase(c) || !c.sellerResponseDueAt) return false;
  return new Date(c.sellerResponseDueAt).getTime() < now.getTime();
}

/** The per-seller-order case entry on the buyer order detail. An open case always wins. */
export type OrderCaseAction =
  | { kind: "view"; caseId: string }
  | { kind: "open" }
  | null;

export function orderCaseAction(
  so: Pick<SellerOrderView, "canOpenCase" | "openCaseId">,
): OrderCaseAction {
  if (so.openCaseId) return { kind: "view", caseId: so.openCaseId };
  if (so.canOpenCase) return { kind: "open" };
  return null;
}

/**
 * Builds the POST /me/seller-orders/{id}/cases body. Returns null when no valid
 * reason is chosen or the statement is blank or too long.
 */
export function buildOpenCaseInput(reasonCode: string | null, statement: string): OpenCaseInput | null {
  const reason = CASE_REASONS.find((r) => r.code === reasonCode)?.code;
  const text = statement.trim();
  if (!reason || !text || text.length > MAX_CASE_TEXT) return null;
  return { reasonCode: reason, statement: text };
}

/** Trimmed seller response, or null when blank or too long. */
export function buildCaseResponse(response: string): string | null {
  const text = response.trim();
  return text && text.length <= MAX_CASE_TEXT ? text : null;
}

/** "YYYY-MM-DD HH:mm" (UTC, as sent) for case timestamps. */
export function caseTimestamp(value: string | null | undefined): string {
  return value ? value.slice(0, 16).replace("T", " ") : "";
}
