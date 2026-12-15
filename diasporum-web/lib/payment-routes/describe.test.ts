import assert from "node:assert/strict";
import { test } from "node:test";
import {
  collectionImpact,
  corridorImpact,
  corridorState,
  corridorWarnings,
  filterCorridors,
  filterRoutes,
  parseCorridorFilters,
  parseRouteFilters,
  payoutImpact,
  routeState,
  routeWarnings,
} from "./describe.ts";
import type { CollectionRoute, Corridor, PayoutRoute } from "./types.ts";

const countries = new Map([
  ["ke", "Kenya (KE)"],
  ["gb", "United Kingdom (GB)"],
  ["et", "Ethiopia (ET)"],
]);
const NOW = new Date("2026-12-15T12:00:00Z");

const collection: CollectionRoute = {
  id: "r1",
  marketCountryId: "gb",
  buyerCountryId: "ke",
  currencyCode: "GBP",
  paymentMethod: "CARD",
  providerAccountId: "a1",
  priority: 10,
  minAmountMinor: null,
  maxAmountMinor: 50000,
  isActive: false,
  effectiveFrom: "2026-01-01T00:00:00Z",
  effectiveUntil: null,
  suspendedReason: null,
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
  providerKey: "STRIPE",
  accountLabel: "UK main",
  accountStatus: "ACTIVE",
};

const payout: PayoutRoute = {
  id: "p1",
  payeeCountryId: "et",
  destinationType: "MOBILE_MONEY",
  currencyCode: "ETB",
  providerAccountId: "a2",
  priority: 100,
  minAmountMinor: null,
  maxAmountMinor: null,
  isActive: true,
  effectiveFrom: "2026-01-01T00:00:00Z",
  effectiveUntil: null,
  suspendedReason: null,
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
  providerKey: "ARIFPAY",
  accountLabel: "Arif ET",
  accountStatus: "ACTIVE",
};

const corridor: Corridor = {
  id: "c1",
  marketCountryId: "gb",
  payeeCountryId: "et",
  marketIso2: "GB",
  payeeIso2: "ET",
  transactionCurrency: "GBP",
  settlementCurrency: "GBP",
  isActive: false,
  complianceApprovedAt: null,
  complianceReference: null,
  notes: null,
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
};

test("collection activation names who is charged, in what, and through which account", () => {
  const text = collectionImpact(collection, countries, true);
  assert.match(text, /Buyers in Kenya \(KE\) shopping in the United Kingdom \(GB\) market paying in GBP/);
  assert.match(text, /charged through Stripe account "UK main"/);
  assert.match(text, /up to £500\.00/);
  assert.match(text, /priority number \(10 here\)/);
});

test("collection route for any buyer says so; deactivation warns about checkout", () => {
  const any = { ...collection, buyerCountryId: null };
  assert.match(collectionImpact(any, countries, true), /^Buyers shopping in the United Kingdom \(GB\) market/);
  assert.match(collectionImpact(any, countries, false), /can't check out/);
});

test("payout impact explains the destination", () => {
  assert.match(payoutImpact(payout, countries, true), /paid in ETB to mobile money through Arif ?pay account "Arif ET"/i);
  assert.match(payoutImpact(payout, countries, false), /buyers can't check out items from these sellers/);
});

test("routeState respects the effective window", () => {
  assert.equal(routeState({ ...collection, isActive: false }, NOW), "inactive");
  assert.equal(routeState({ ...collection, isActive: true }, NOW), "live");
  assert.equal(routeState({ ...collection, isActive: true, effectiveFrom: "2027-01-01T00:00:00Z" }, NOW), "scheduled");
  assert.equal(routeState({ ...collection, isActive: true, effectiveUntil: "2026-12-01T00:00:00Z" }, NOW), "expired");
});

test("routeWarnings flags an inactive account and an unsupported settlement currency", () => {
  assert.deepEqual(routeWarnings("collection", collection, { id: "a1", status: "ACTIVE", settlementCurrencies: ["GBP"] }, NOW), []);
  assert.deepEqual(routeWarnings("collection", collection, { id: "a1", status: "ACTIVE", settlementCurrencies: null }, NOW), []);

  const suspended = routeWarnings("collection", collection, { id: "a1", status: "SUSPENDED", settlementCurrencies: ["GBP"] }, NOW);
  assert.equal(suspended.length, 1);
  assert.match(suspended[0], /provider account is suspended/);

  const unsupported = routeWarnings("collection", collection, { id: "a1", status: "ACTIVE", settlementCurrencies: ["USD", "EUR"] }, NOW);
  assert.equal(unsupported.length, 1);
  assert.match(unsupported[0], /doesn't settle GBP without currency conversion \(it settles USD, EUR\)/);

  // payout routes are not checked against settlement currencies by the database
  assert.deepEqual(routeWarnings("payout", payout, { id: "a2", status: "ACTIVE", settlementCurrencies: ["USD"] }, NOW), []);
  assert.equal(routeWarnings("collection", collection, undefined, NOW).length, 1);
});

test("routeWarnings notes a scheduled or expired window", () => {
  const account = { id: "a1", status: "ACTIVE", settlementCurrencies: null };
  const scheduled = { ...collection, isActive: true, effectiveFrom: "2027-01-01T00:00:00Z" };
  assert.match(routeWarnings("collection", scheduled, account, NOW)[0], /start date is still in the future/);
  const expired = { ...collection, isActive: true, effectiveUntil: "2026-01-02T00:00:00Z" };
  assert.match(routeWarnings("collection", expired, account, NOW)[0], /end date has passed/);
});

test("parseRouteFilters drops malformed values and normalises case", () => {
  assert.deepEqual(parseRouteFilters({ currency: "gbp", provider: "stripe", method: "card", status: "active", country: "gb" }), {
    country: "gb",
    currency: "GBP",
    provider: "STRIPE",
    method: "CARD",
    status: "active",
  });
  const bad = parseRouteFilters({ currency: "pounds", status: "maybe", country: [""] });
  assert.equal(bad.currency, undefined);
  assert.equal(bad.status, undefined);
  assert.equal(bad.country, undefined);
  assert.equal(parseRouteFilters({ currency: ["eur", "usd"] }).currency, "EUR");
});

test("filterRoutes matches collection routes by market or buyer country, method, provider, status", () => {
  const other: CollectionRoute = { ...collection, id: "r2", marketCountryId: "ke", buyerCountryId: null, currencyCode: "KES", paymentMethod: "MPESA", providerKey: "ARIFPAY", isActive: true };
  const all = [collection, other];
  assert.deepEqual(filterRoutes("collection", all, {}).map((r) => r.id), ["r1", "r2"]);
  assert.deepEqual(filterRoutes("collection", all, { country: "ke" }).map((r) => r.id), ["r1", "r2"]);
  assert.deepEqual(filterRoutes("collection", all, { country: "gb" }).map((r) => r.id), ["r1"]);
  assert.deepEqual(filterRoutes("collection", all, { currency: "KES" }).map((r) => r.id), ["r2"]);
  assert.deepEqual(filterRoutes("collection", all, { provider: "STRIPE" }).map((r) => r.id), ["r1"]);
  assert.deepEqual(filterRoutes("collection", all, { method: "MPESA" }).map((r) => r.id), ["r2"]);
  assert.deepEqual(filterRoutes("collection", all, { status: "active" }).map((r) => r.id), ["r2"]);
  assert.deepEqual(filterRoutes("collection", all, { status: "inactive" }).map((r) => r.id), ["r1"]);
});

test("filterRoutes matches payout routes by payee country and destination type", () => {
  assert.equal(filterRoutes("payout", [payout], { country: "et", method: "MOBILE_MONEY" }).length, 1);
  assert.equal(filterRoutes("payout", [payout], { country: "gb" }).length, 0);
  assert.equal(filterRoutes("payout", [payout], { method: "BANK_ACCOUNT" }).length, 0);
});

test("corridorState walks approval, activation and the no-FX rule", () => {
  assert.equal(corridorState(corridor), "awaiting-approval");
  assert.equal(corridorState({ ...corridor, complianceApprovedAt: "2026-02-01T00:00:00Z" }), "approved");
  assert.equal(corridorState({ ...corridor, complianceApprovedAt: "2026-02-01T00:00:00Z", isActive: true }), "live");
  assert.equal(corridorState({ ...corridor, settlementCurrency: "ETB" }), "needs-fx");
});

test("corridorWarnings explains the no-FX rule and missing approval", () => {
  assert.match(corridorWarnings(corridor)[0], /Not yet approved/);
  const fx = corridorWarnings({ ...corridor, settlementCurrency: "ETB", complianceApprovedAt: "2026-02-01T00:00:00Z" });
  assert.equal(fx.length, 1);
  assert.match(fx[0], /settles ETB for GBP purchases.*no conversion/);
  assert.deepEqual(corridorWarnings({ ...corridor, complianceApprovedAt: "2026-02-01T00:00:00Z" }), []);
});

test("corridorImpact describes both directions", () => {
  assert.match(corridorImpact(corridor, true), /Buyers in GB will be able to buy from sellers paid out in ET, paying in GBP.*no conversion/);
  assert.match(corridorImpact(corridor, false), /no longer be able to check out GBP items/);
});

test("filterCorridors matches either country, currency and status", () => {
  const other: Corridor = { ...corridor, id: "c2", marketCountryId: "ke", payeeCountryId: "gb", transactionCurrency: "KES", settlementCurrency: "KES", isActive: true };
  const all = [corridor, other];
  assert.deepEqual(filterCorridors(all, { country: "gb" }).map((c) => c.id), ["c1", "c2"]);
  assert.deepEqual(filterCorridors(all, { country: "et" }).map((c) => c.id), ["c1"]);
  assert.deepEqual(filterCorridors(all, { currency: "KES" }).map((c) => c.id), ["c2"]);
  assert.deepEqual(filterCorridors(all, { status: "active" }).map((c) => c.id), ["c2"]);
  assert.deepEqual(parseCorridorFilters({ currency: "kes", status: "inactive" }), { country: undefined, currency: "KES", status: "inactive" });
});
