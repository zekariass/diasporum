import assert from "node:assert/strict";
import { test } from "node:test";
import {
  checkFailed,
  checkNote,
  checkPaid,
  isTaxLiability,
  parseCurrencyList,
  readCurrencyArray,
  taxLiabilityToForm,
  utcInstant,
} from "./validate.ts";

test("checkPaid trims the reference and turns a blank note into null", () => {
  assert.deepEqual(checkPaid("  TXN-123  ", "   "), { ok: true, value: { reference: "TXN-123", note: null } });
  assert.deepEqual(checkPaid("TXN-123", " paid via bank "), { ok: true, value: { reference: "TXN-123", note: "paid via bank" } });
});

test("checkPaid enforces the reference and note bounds", () => {
  assert.equal(checkPaid("ab", "").ok, false);
  assert.equal(checkPaid("x".repeat(121), "").ok, false);
  assert.equal(checkPaid("x".repeat(120), "").ok, true);
  assert.equal(checkPaid("abc", "n".repeat(1001)).ok, false);
  assert.equal(checkPaid("abc", "n".repeat(1000)).ok, true);
});

test("checkFailed needs at least five characters", () => {
  assert.equal(checkFailed("  bad ").ok, false);
  assert.deepEqual(checkFailed(" returned by bank "), { ok: true, value: "returned by bank" });
});

test("checkNote applies the given minimum", () => {
  assert.equal(checkNote("too short", 10).ok, false);
  assert.equal(checkNote("long enough!", 10).ok, true);
});

test("parseCurrencyList upper-cases, de-duplicates and validates", () => {
  assert.deepEqual(parseCurrencyList("gbp, USD eur;gbp"), { ok: true, value: ["GBP", "USD", "EUR"] });
  assert.equal(parseCurrencyList("  ,  ").ok, false);
  const bad = parseCurrencyList("GBP, US");
  assert.equal(bad.ok, false);
  if (!bad.ok) assert.match(bad.error, /"US"/);
});

test("tax liability maps null to AUTO and validates values", () => {
  assert.equal(taxLiabilityToForm(null), "AUTO");
  assert.equal(taxLiabilityToForm("SELLER"), "SELLER");
  assert.equal(taxLiabilityToForm("nonsense"), "AUTO");
  assert.equal(isTaxLiability("PLATFORM"), true);
  assert.equal(isTaxLiability("platform"), false);
});

test("readCurrencyArray accepts arrays, postgres literals and null", () => {
  assert.equal(readCurrencyArray(null), null);
  assert.deepEqual(readCurrencyArray(["GBP", "USD"]), ["GBP", "USD"]);
  assert.deepEqual(readCurrencyArray("{GBP,USD}"), ["GBP", "USD"]);
  assert.deepEqual(readCurrencyArray("{}"), []);
});

test("utcInstant converts datetime-local values as UTC", () => {
  assert.equal(utcInstant("2026-12-01T09:30"), "2026-12-01T09:30:00.000Z");
  assert.equal(utcInstant(""), null);
  assert.equal(utcInstant("2026-13-40T99:00"), null);
});
