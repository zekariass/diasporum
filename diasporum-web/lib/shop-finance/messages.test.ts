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

test("every payment route and corridor code has a specific message", () => {
  for (const code of [
    "ROUTE_PROVIDER_ACCOUNT_NOT_ACTIVE",
    "ROUTE_CAPABILITY_NOT_ENABLED",
    "ROUTE_SETTLEMENT_CURRENCY_NOT_SUPPORTED",
    "COLLECTION_ROUTE_NOT_FOUND",
    "PAYOUT_ROUTE_NOT_FOUND",
    "CORRIDOR_NOT_FOUND",
    "CK_CORRIDOR_ACTIVE_REQUIRES_APPROVAL",
    "CK_CORRIDOR_NO_FX",
    "CORRIDOR_REQUIRES_FX",
    "COMPLIANCE_REFERENCE_REQUIRED",
    "CURRENCY_CODE_INVALID",
    "PAYMENT_METHOD_INVALID",
    "DESTINATION_TYPE_INVALID",
    "TRANSACTION_CURRENCY_INVALID",
    "PAYMENTS_CONFIGURATION_REJECTED",
  ]) {
    const text = shopFinanceError(code, "raw backend text");
    assert.ok(!text.includes("raw backend text"), `${code} fell through to the raw message`);
    assert.ok(!text.includes(code), `${code} leaked the machine code`);
  }
});

test("route activation messages are plain-language and name the fix", () => {
  assert.match(shopFinanceError("ROUTE_SETTLEMENT_CURRENCY_NOT_SUPPORTED"), /doesn't settle/);
  assert.match(shopFinanceError("ROUTE_CAPABILITY_NOT_ENABLED"), /capability/);
  assert.match(shopFinanceError("ROUTE_PROVIDER_ACCOUNT_NOT_ACTIVE"), /account of this route isn't active/);
  assert.match(shopFinanceError("CK_CORRIDOR_NO_FX"), /no currency conversion/);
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
