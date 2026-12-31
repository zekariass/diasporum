import assert from "node:assert/strict";
import { test } from "node:test";
import { checkRejection, checkSummary, formatMajor, proofError, purposeLabel } from "./proofs.ts";

test("purposeLabel names what a manual payment buys", () => {
  assert.equal(purposeLabel("AD_DEPOSIT"), "Ad campaign funds");
  assert.equal(purposeLabel("SUBSCRIPTION"), "Premium subscription");
  assert.equal(purposeLabel(null), "Premium subscription");
  assert.equal(purposeLabel("EVENT_TICKET"), "Event ticket");
});

test("formatMajor formats major units in the currency", () => {
  assert.equal(formatMajor(1500, "GBP"), "£1,500.00");
  assert.equal(formatMajor(null, "GBP"), "—");
  assert.equal(formatMajor(10, null), "—");
});

test("proofError maps known codes and keeps unknown ones", () => {
  assert.match(proofError("BILLING_PROOF_NOT_PENDING", "x"), /already reviewed/);
  assert.equal(proofError("SOMETHING", "Broken"), "Broken (SOMETHING)");
});

test("checkRejection needs a short, real reason", () => {
  assert.deepEqual(checkRejection("  Blurry receipt  "), { ok: true, value: "Blurry receipt" });
  assert.equal(checkRejection("no").ok, false);
  assert.equal(checkRejection("x".repeat(501)).ok, false);
});

test("checkSummary shows what the automatic check found", () => {
  assert.deepEqual(checkSummary("MISMATCH", "The receipt is for 200 ETB."), { tone: "danger", text: "The receipt is for 200 ETB." });
  assert.equal(checkSummary("VERIFIED", null).tone, "success");
  assert.equal(checkSummary(null, null).text, "Not checked automatically");
});
