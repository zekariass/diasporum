import assert from "node:assert/strict";
import { test } from "node:test";
import {
  checkCode,
  checkComplianceReference,
  checkCorridorCountries,
  checkCurrency,
  checkLimits,
  checkNotes,
  checkPriority,
  checkReason,
  toMinor,
} from "./validate.ts";

test("checkCode upper-cases and normalises separators", () => {
  assert.deepEqual(checkCode(" bank transfer ", "Payment method"), { ok: true, value: "BANK_TRANSFER" });
  assert.deepEqual(checkCode("apple-pay", "Payment method"), { ok: true, value: "APPLE_PAY" });
  assert.equal(checkCode("", "Payment method").ok, false);
  assert.equal(checkCode("3ds", "Payment method").ok, false);
  assert.equal(checkCode("card!", "Payment method").ok, false);
});

test("checkCurrency wants three letters", () => {
  assert.deepEqual(checkCurrency(" gbp "), { ok: true, value: "GBP" });
  assert.equal(checkCurrency("GB").ok, false);
  assert.equal(checkCurrency("G1P").ok, false);
});

test("checkPriority defaults to 100 and enforces 0..10000", () => {
  assert.deepEqual(checkPriority(""), { ok: true, value: 100 });
  assert.deepEqual(checkPriority("0"), { ok: true, value: 0 });
  assert.deepEqual(checkPriority(" 10000 "), { ok: true, value: 10000 });
  assert.equal(checkPriority("10001").ok, false);
  assert.equal(checkPriority("-1").ok, false);
  assert.equal(checkPriority("1.5").ok, false);
  assert.equal(checkPriority("abc").ok, false);
});

test("toMinor honours the currency's minor unit", () => {
  assert.equal(toMinor("25", "GBP"), 2500);
  assert.equal(toMinor("12.5", "GBP"), 1250);
  assert.equal(toMinor("12.345", "GBP"), null);
  assert.equal(toMinor("500", "JPY"), 500);
  assert.equal(toMinor("500.5", "JPY"), null);
  assert.equal(toMinor("1.234", "KWD"), 1234);
  assert.equal(toMinor("-1", "GBP"), null);
  assert.equal(toMinor("", "GBP"), null);
});

test("checkLimits treats blank as no limit and allows a zero minimum", () => {
  assert.deepEqual(checkLimits("", "", "GBP"), { ok: true, value: { minAmountMinor: null, maxAmountMinor: null } });
  assert.deepEqual(checkLimits("0", "100", "GBP"), { ok: true, value: { minAmountMinor: 0, maxAmountMinor: 10000 } });
  assert.deepEqual(checkLimits("5.00", "", "GBP"), { ok: true, value: { minAmountMinor: 500, maxAmountMinor: null } });
});

test("checkLimits rejects a zero or inverted maximum and over-precise amounts", () => {
  assert.equal(checkLimits("", "0", "GBP").ok, false);
  const inverted = checkLimits("50", "10", "GBP");
  assert.equal(inverted.ok, false);
  if (!inverted.ok) assert.match(inverted.error, /below the minimum/);
  assert.equal(checkLimits("1.234", "", "GBP").ok, false);
  assert.equal(checkLimits("abc", "", "GBP").ok, false);
  assert.deepEqual(checkLimits("10", "10", "GBP"), { ok: true, value: { minAmountMinor: 1000, maxAmountMinor: 1000 } });
});

test("checkReason and checkComplianceReference enforce their minimum lengths", () => {
  assert.equal(checkReason("no").ok, false);
  assert.deepEqual(checkReason("  provider outage "), { ok: true, value: "provider outage" });
  assert.equal(checkReason("x".repeat(501)).ok, false);
  assert.equal(checkComplianceReference("ab").ok, false);
  assert.deepEqual(checkComplianceReference(" LEGAL-42 "), { ok: true, value: "LEGAL-42" });
  assert.equal(checkComplianceReference("x".repeat(201)).ok, false);
});

test("checkNotes turns blank into null", () => {
  assert.deepEqual(checkNotes("   "), { ok: true, value: null });
  assert.deepEqual(checkNotes(" ok "), { ok: true, value: "ok" });
  assert.equal(checkNotes("n".repeat(1001)).ok, false);
});

test("a corridor needs two different countries", () => {
  assert.equal(checkCorridorCountries("a", "a").ok, false);
  assert.equal(checkCorridorCountries("a", "b").ok, true);
});
