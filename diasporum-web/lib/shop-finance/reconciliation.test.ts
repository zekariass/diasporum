import assert from "node:assert/strict";
import { test } from "node:test";
import { itemTypeLabel, parseSummary, summaryEntries, withListDefaults } from "./reconciliation.ts";

test("parseSummary reads the run summary including balancePayouts", () => {
  const s = parseSummary('{"payments":4,"refunds":1,"transfers":2,"balancePayouts":3,"matched":9,"exceptions":1,"extra":"x"}');
  assert.deepEqual(s, { payments: 4, refunds: 1, transfers: 2, balancePayouts: 3, matched: 9, exceptions: 1 });
});

test("parseSummary tolerates missing, malformed and non-object input", () => {
  assert.equal(parseSummary(null), null);
  assert.equal(parseSummary(""), null);
  assert.equal(parseSummary("not json"), null);
  assert.equal(parseSummary("[1,2]"), null);
  assert.deepEqual(parseSummary("{}"), {});
});

test("summaryEntries keeps display order and skips absent keys (older runs have no balancePayouts)", () => {
  assert.deepEqual(summaryEntries({ exceptions: 2, payments: 5 }), [
    { label: "Payments", value: 5 },
    { label: "Exceptions", value: 2 },
  ]);
  assert.deepEqual(summaryEntries({ balancePayouts: 0 }), [{ label: "Balance payouts", value: 0 }]);
  assert.deepEqual(summaryEntries(null), []);
});

test("PAYOUT items are labelled as balance payouts", () => {
  assert.equal(itemTypeLabel("PAYOUT"), "Balance payout");
  assert.equal(itemTypeLabel("PAYMENT"), "Payment");
  assert.equal(itemTypeLabel("SOMETHING"), "SOMETHING");
});

test("withListDefaults fills the failures keys an older backend omits", () => {
  const out = withListDefaults({ failedTransfers: [1] } as Record<string, unknown[]>, ["failedTransfers", "failedManualPayouts", "failedBalancePayouts"]);
  assert.deepEqual(out, { failedTransfers: [1], failedManualPayouts: [], failedBalancePayouts: [] });
});
