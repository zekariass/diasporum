import assert from "node:assert/strict";
import { test } from "node:test";
import { describeError } from "../console/messages.ts";
import { TICKETING_MESSAGES } from "./messages.ts";

test("every ticketing admin code has a specific message", () => {
  for (const code of [
    "TICKET_FEE_CURRENCY_INVALID",
    "TICKET_FEE_COMMISSION_INVALID",
    "TICKET_FEE_FIXED_FEE_INVALID",
    "TICKET_FEE_MODEL_INVALID",
    "TICKET_FEE_SPLIT_INVALID",
    "TICKET_FEE_MIN_PAYOUT_INVALID",
    "TICKET_FEE_PAYOUT_DELAY_INVALID",
    "TICKET_FEE_CATEGORY_COUNTRY_MISMATCH",
    "TICKET_FEE_RULE_NOT_FOUND",
    "PAYOUT_NOT_FOUND",
    "PAYOUT_STATE_INVALID",
    "PAYOUT_ACCOUNT_NOT_VERIFIED",
    "PAYOUT_BLOCKED_EVENT_CANCELLED",
    "PAYOUT_BLOCKED_OPEN_DISPUTE",
    "PAYOUT_INSUFFICIENT_BALANCE",
    "PAYOUT_ACCOUNT_NOT_FOUND",
    "MANUAL_REFUND_REFERENCE_REQUIRED",
    "REFUND_NOT_AWAITING_MANUAL_PAYOUT",
    "REFUND_HANDLED_BY_PROVIDER",
    "REFUND_REASON_REQUIRED",
    "REFUND_ALREADY_REQUESTED",
    "ORDER_NOT_FOUND",
    "ORDER_NOT_REFUNDABLE",
    "NO_REFUNDABLE_TICKETS",
    "TICKET_NOT_FOUND",
    "TICKET_NOT_REFUNDABLE",
    "PLATFORM_ADMIN_REQUIRED",
  ]) {
    const text = describeError(TICKETING_MESSAGES, code, "raw backend text");
    assert.ok(!text.includes("raw backend text"), `${code} fell through to the raw message`);
    assert.ok(!text.includes(code), `${code} leaked the machine code`);
  }
});

test("unknown codes fall back to the backend message and keep the code", () => {
  assert.equal(describeError(TICKETING_MESSAGES, "SOMETHING_NEW", "Oops"), "Oops (SOMETHING_NEW)");
  assert.equal(describeError(TICKETING_MESSAGES, "SOMETHING_NEW"), "The request could not be processed (SOMETHING_NEW).");
});
