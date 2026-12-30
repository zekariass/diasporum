import assert from "node:assert/strict";
import { test } from "node:test";
import { checkFeeRule, checkNotes, checkOptionalAmount, checkReason, checkReference, parseIdList, percentToBps, toMinorOrZero, type FeeRuleFields } from "./validate.ts";

const KE = "6f1c7a52-6a0e-4c43-9a43-2b1e7f6b3d10";
const CAT = "0b9f2e1c-1d2e-4f3a-8b4c-5d6e7f8a9b0c";

function fields(overrides: Partial<FeeRuleFields> = {}): FeeRuleFields {
  return {
    countryId: "",
    eventCategoryId: "",
    commissionPercent: "5",
    fixedFee: "0.30",
    currencyCode: "gbp",
    feeModel: "BUYER_PAYS",
    organiserSplitPercent: "",
    minPayoutAmount: "",
    payoutDelayDays: "7",
    ...overrides,
  };
}

test("percentToBps converts percentages with up to two decimals", () => {
  assert.equal(percentToBps("5", 5000), 500);
  assert.equal(percentToBps("2.5", 5000), 250);
  assert.equal(percentToBps("2.55%", 5000), 255);
  assert.equal(percentToBps("0", 5000), 0);
  assert.equal(percentToBps("50", 5000), 5000);
  assert.equal(percentToBps("50.01", 5000), null);
  assert.equal(percentToBps("1.234", 5000), null);
  assert.equal(percentToBps("-1", 5000), null);
  assert.equal(percentToBps("abc", 5000), null);
});

test("toMinorOrZero honours the currency exponent and allows zero", () => {
  assert.equal(toMinorOrZero("0.30", "GBP"), 30);
  assert.equal(toMinorOrZero("0", "GBP"), 0);
  assert.equal(toMinorOrZero("100", "JPY"), 100);
  assert.equal(toMinorOrZero("1.5", "JPY"), null);
  assert.equal(toMinorOrZero("1.234", "KWD"), 1234);
  assert.equal(toMinorOrZero("1.001", "GBP"), null);
  assert.equal(toMinorOrZero("", "GBP"), null);
});

test("checkFeeRule builds a global buyer-pays rule", () => {
  const r = checkFeeRule(fields());
  assert.deepEqual(r, {
    ok: true,
    value: {
      countryId: null,
      eventCategoryId: null,
      commissionRateBps: 500,
      fixedFeeMinor: 30,
      currencyCode: "GBP",
      feeModel: "BUYER_PAYS",
      organiserSplitBps: null,
      minPayoutAmount: null,
      payoutDelayDays: 7,
    },
  });
});

test("checkFeeRule keeps the country and category, and a blank fixed fee is zero", () => {
  const r = checkFeeRule(fields({ countryId: KE, eventCategoryId: CAT, fixedFee: "", currencyCode: "KES", minPayoutAmount: "500" }));
  assert.ok(r.ok);
  assert.equal(r.value.countryId, KE);
  assert.equal(r.value.eventCategoryId, CAT);
  assert.equal(r.value.fixedFeeMinor, 0);
  assert.equal(r.value.minPayoutAmount, 500);
});

test("a split rule needs the organiser's share; other models never send one", () => {
  assert.equal(checkFeeRule(fields({ feeModel: "SPLIT" })).ok, false);
  const split = checkFeeRule(fields({ feeModel: "SPLIT", organiserSplitPercent: "40" }));
  assert.ok(split.ok);
  assert.equal(split.value.organiserSplitBps, 4000);
  const absorbs = checkFeeRule(fields({ feeModel: "ORGANISER_ABSORBS", organiserSplitPercent: "40" }));
  assert.ok(absorbs.ok);
  assert.equal(absorbs.value.organiserSplitBps, null);
  assert.equal(checkFeeRule(fields({ feeModel: "SPLIT", organiserSplitPercent: "101" })).ok, false);
});

test("checkFeeRule rejects what the backend rejects", () => {
  assert.equal(checkFeeRule(fields({ currencyCode: "GB" })).ok, false);
  assert.equal(checkFeeRule(fields({ commissionPercent: "51" })).ok, false);
  assert.equal(checkFeeRule(fields({ feeModel: "FREE" })).ok, false);
  assert.equal(checkFeeRule(fields({ payoutDelayDays: "91" })).ok, false);
  assert.equal(checkFeeRule(fields({ payoutDelayDays: "-1" })).ok, false);
  assert.equal(checkFeeRule(fields({ payoutDelayDays: "" })).ok, false);
  assert.equal(checkFeeRule(fields({ minPayoutAmount: "-5" })).ok, false);
  assert.equal(checkFeeRule(fields({ countryId: "kenya" })).ok, false);
  assert.equal(checkFeeRule(fields({ eventCategoryId: "music" })).ok, false);
});

test("checkOptionalAmount allows blank and the currency's decimals only", () => {
  assert.deepEqual(checkOptionalAmount("", "GBP", "x"), { ok: true, value: null });
  assert.deepEqual(checkOptionalAmount("20.50", "GBP", "x"), { ok: true, value: 20.5 });
  assert.equal(checkOptionalAmount("20.5", "JPY", "x").ok, false);
  assert.equal(checkOptionalAmount("20.555", "GBP", "x").ok, false);
});

test("references, reasons and notes are trimmed and length-checked", () => {
  assert.deepEqual(checkReference("  TX-1  "), { ok: true, value: "TX-1" });
  assert.equal(checkReference("   ").ok, false);
  assert.equal(checkReference("x".repeat(201)).ok, false);
  assert.deepEqual(checkReason(" duplicate "), { ok: true, value: "duplicate" });
  assert.equal(checkReason("no").ok, false);
  assert.equal(checkReason("x".repeat(2001)).ok, false);
  assert.deepEqual(checkNotes("  ", false), { ok: true, value: null });
  assert.equal(checkNotes("  ", true).ok, false);
  assert.deepEqual(checkNotes(" bank letter ", true), { ok: true, value: "bank letter" });
});

test("parseIdList splits, de-duplicates and lower-cases ticket IDs", () => {
  assert.deepEqual(parseIdList(""), { ok: true, value: [] });
  assert.deepEqual(parseIdList(`${KE.toUpperCase()}, ${CAT}\n${KE}`), { ok: true, value: [KE, CAT] });
  assert.equal(parseIdList(`${KE} not-an-id`).ok, false);
});
