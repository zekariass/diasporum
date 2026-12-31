import assert from "node:assert/strict";
import { test } from "node:test";
import { checkAccounts, countryWarnings, paymentMethodsError, platformSummary } from "./payment-methods.ts";
import type { CountryPaymentMethods, PaymentMethodsView } from "./types.ts";

const country = (over: Partial<CountryPaymentMethods> = {}): CountryPaymentMethods => ({
  countryId: "et",
  iso2: "ET",
  name: "Ethiopia",
  localPaymentPlatforms: ["ANDROID", "IOS"],
  methods: [
    { providerKey: "ARIFPAY", displayName: "ArifPay", active: true, ready: true },
    { providerKey: "BANK_TRANSFER", displayName: "Manual transfer", active: true, ready: true },
  ],
  accounts: [{ bank: "CBE", bankName: "CBE", accountName: "Diasporum", accountNumber: "1000123456789" }],
  ...over,
});
const view = (over: Partial<PaymentMethodsView> = {}): PaymentMethodsView => ({
  storeReady: true,
  transferCheckReady: true,
  checkedBanks: [],
  countries: [],
  ...over,
});

test("platformSummary says what members really pay with", () => {
  assert.equal(platformSummary(country(), "IOS"), "ArifPay or Manual transfer");
  assert.equal(platformSummary(country({ localPaymentPlatforms: ["ANDROID"] }), "IOS"), "App Store only");
  assert.match(platformSummary(country({ methods: [] }), "ANDROID"), /no method is ready/);
});

test("countryWarnings names only what is missing", () => {
  assert.deepEqual(countryWarnings(country(), view(), true), []);
  // The store does not matter where it is not used.
  assert.deepEqual(countryWarnings(country(), view({ storeReady: false }), true), []);
  const missing = countryWarnings(
    country({ accounts: [], methods: country().methods.map((m) => ({ ...m, ready: false })) }),
    view({ transferCheckReady: false }),
    false,
  );
  assert.equal(missing.length, 4);
  assert.match(missing[0], /can't pay in the app/);
  // Everything through the store: only the store matters.
  assert.equal(countryWarnings(country({ localPaymentPlatforms: [], accounts: [] }), view({ storeReady: false }), false).length, 1);
});

test("checkAccounts drops empty rows and refuses incomplete ones", () => {
  const row = { bank: "CBE", bankName: "", accountName: " Diasporum ", accountNumber: "1000123456789" };
  const empty = { bank: null, bankName: "", accountName: "", accountNumber: "" };
  assert.deepEqual(checkAccounts(JSON.stringify([row, empty]), ["CBE"]), {
    ok: true,
    value: [{ bank: "CBE", bankName: "", accountName: "Diasporum", accountNumber: "1000123456789" }],
  });
  assert.deepEqual(checkAccounts("[]", ["CBE"]), { ok: true, value: [] });
  for (const bad of [
    [row, row],
    [{ ...row, bank: "OTHER" }],
    [{ ...row, bank: null }],
    [{ ...row, accountName: "" }],
    [{ ...row, accountNumber: "12" }],
    Array.from({ length: 11 }, () => ({ ...row, bank: null, bankName: "Awash" })),
  ]) {
    assert.equal(checkAccounts(JSON.stringify(bad), ["CBE"]).ok, false);
  }
  assert.equal(checkAccounts("nope", []).ok, false);
});

test("known codes never show the raw message", () => {
  assert.ok(!paymentMethodsError("BILLING_ACCOUNTS_INVALID", "raw").includes("raw"));
  assert.equal(paymentMethodsError("X", "Broken"), "Broken (X)");
});
