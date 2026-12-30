import assert from "node:assert/strict";
import { test } from "node:test";
import { billingError, checkAmount, checkEndDate, checkLimit, featureSummary, termLabel, yearlyDeals } from "./plans.ts";
import type { PlanFeature, PlanPrice } from "./types.ts";

const price = (over: Partial<PlanPrice>): PlanPrice => ({
  id: "p",
  countryId: null,
  countryName: null,
  currencyCode: "GBP",
  amount: 5,
  billingInterval: "MONTH",
  intervalCount: 1,
  billingArrangement: "RECURRING",
  storeProductId: null,
  ...over,
});

test("a blank limit means no limit only where the feature allows it", () => {
  assert.deepEqual(checkLimit("", false), { ok: true, value: null });
  assert.equal(checkLimit(" ", true).ok, false);
  assert.deepEqual(checkLimit("5,000", true), { ok: true, value: 5000 });
  assert.deepEqual(checkLimit("0", true), { ok: true, value: 0 });
  for (const bad of ["-1", "1.5", "abc"]) assert.equal(checkLimit(bad, false).ok, false);
});

test("prices must be positive with at most two decimals", () => {
  assert.deepEqual(checkAmount("4.99"), { ok: true, value: "4.99" });
  for (const bad of ["0", "", "4.999", "-3", "free"]) assert.equal(checkAmount(bad).ok, false);
});

test("a plan lasts through its end date", () => {
  const now = new Date("2026-12-30T10:00:00Z");
  assert.deepEqual(checkEndDate("", now), { ok: true, value: null });
  assert.deepEqual(checkEndDate("2026-12-30", now), { ok: true, value: "2026-12-30T23:59:59.000Z" });
  assert.equal(checkEndDate("2026-12-29", now).ok, false);
  assert.equal(checkEndDate("soon", now).ok, false);
});

test("yearly is compared with twelve months in the same market", () => {
  const monthly = price({ amount: 5 });
  assert.equal(yearlyDeals([monthly, price({ billingInterval: "YEAR", amount: 48 })])[0].saving, 20);
  assert.ok(yearlyDeals([monthly, price({ billingInterval: "YEAR", amount: 60 })])[0].saving <= 0);
  assert.equal(yearlyDeals([monthly, price({ intervalCount: 12, amount: 48 })])[0].saving, 20);
  assert.deepEqual(yearlyDeals([monthly, price({ billingInterval: "YEAR", countryId: "de", amount: 48 })]), []);
});

test("terms and limits read as words", () => {
  assert.equal(termLabel(price({})), "Every month");
  assert.equal(termLabel(price({ intervalCount: 3 })), "Every 3 months");
  const feature = { enabled: true, kind: "QUOTA", quantityLimit: 1, resetPeriod: "MONTH" } as PlanFeature;
  assert.equal(featureSummary(feature), "1 per month");
  assert.equal(featureSummary({ ...feature, kind: "LIMIT", quantityLimit: null }), "No limit");
  assert.equal(featureSummary({ ...feature, enabled: false }), "Not included");
});

test("known codes never show the raw message", () => {
  assert.ok(!billingError("BILLING_LIMIT_REQUIRED", "raw").includes("raw"));
  assert.ok(billingError("SOMETHING_NEW", "Bad request").includes("SOMETHING_NEW"));
});
