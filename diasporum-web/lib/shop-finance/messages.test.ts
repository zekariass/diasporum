import assert from "node:assert/strict";
import { test } from "node:test";
import { shopFinanceError, splitCode } from "./messages.ts";

test("splitCode separates the currency suffix", () => {
  assert.deepEqual(splitCode("SETTLEMENT_CURRENCY_IN_USE:EUR"), { base: "SETTLEMENT_CURRENCY_IN_USE", detail: "EUR" });
  assert.deepEqual(splitCode("REASON_REQUIRED"), { base: "REASON_REQUIRED", detail: "" });
});

test("every manual payout and early-release code has a specific message", () => {
  for (const code of [
    "SETTLEMENT_REFERENCE_REQUIRED",
    "SETTLEMENT_NOTE_TOO_LONG",
    "REASON_REQUIRED",
    "MANUAL_PAYOUT_NOT_FOUND",
    "MANUAL_PAYOUT_NOT_AWAITING",
    "MANUAL_PAYOUT_DETAILS_NOT_FOUND",
    "EARNINGS_HELD_CHARGEBACK_OPEN",
    "EARNINGS_HELD_CASE_OPEN",
    "EARNINGS_HELD_RETURN_OPEN",
    "INVALID_TAX_LIABLE_PARTY",
    "SETTLEMENT_CURRENCY_INVALID",
    "SETTLEMENT_CURRENCIES_REQUIRED",
    "ROUTE_SETTLEMENT_CURRENCY_NOT_SUPPORTED",
    "CORRIDOR_REQUIRES_FX",
  ]) {
    const text = shopFinanceError(code, "raw backend text");
    assert.ok(!text.includes("raw backend text"), `${code} fell through to the raw message`);
    assert.ok(!text.includes(code), `${code} leaked the machine code`);
  }
});

test("currency-suffixed codes name the currency", () => {
  assert.match(shopFinanceError("MARKET_CURRENCY_NOT_SETTLEABLE:KES"), /^KES /);
  assert.match(shopFinanceError("SETTLEMENT_CURRENCY_IN_USE:EUR"), /^EUR /);
  assert.match(shopFinanceError("CURRENCY_NOT_SETTLEABLE:NGN"), /^NGN /);
});

test("unknown codes fall back to the backend message and keep the code", () => {
  assert.equal(shopFinanceError("SOMETHING_NEW", "Oops"), "Oops (SOMETHING_NEW)");
  assert.equal(shopFinanceError("SOMETHING_NEW"), "The request could not be processed (SOMETHING_NEW).");
});
