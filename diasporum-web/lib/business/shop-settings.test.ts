import assert from "node:assert/strict";
import { test } from "node:test";
import {
  addressLines, areaInput, communitiesInput, communityChoices, countryList, daysText, dispatchInput, draftFromCommunities, draftFromDispatch,
  draftFromMethod, draftFromShop, findMethod, methodDays, methodInput, methodPrice, missingSteps, needsReview, ruleText, setupIsDone,
  shopInput, shopMove, shopRule, shopStatus, toggleCommunity,
} from "./shop-settings.ts";
import type { MyCommunity, SellerShopDetail, ShippingMethod, ShippingProfile } from "./types.ts";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const shop = (change: Partial<SellerShopDetail> = {}): SellerShopDetail => ({
  shop: { id: id(1), primaryMarketCountryId: id(2), name: "Genna Market", description: "Spices", status: "ACTIVE", publishedAt: "2026-12-01T00:00:00Z", showOriginTown: false },
  logoMediaId: id(10), logoUrl: null, coverMediaId: null, coverUrl: null, gallery: [{ mediaId: id(11), url: null }, { mediaId: id(12), url: null }],
  policies: [], shippingProfile: null, readiness: [], ...change,
});
const profile: ShippingProfile = {
  origin: { countryId: id(2), countryName: "United Kingdom", line1: "1 High Street", line2: null, city: "London", region: null, postalCode: "E1 1AA" },
  handlingMinDays: 0, handlingMaxDays: 2, defaultWeightGrams: 500, defaultLengthMm: 305, defaultWidthMm: null, defaultHeightMm: null,
};
const rules = { baseRateMinor: null, perKgRateMinor: null, freeAboveMinor: null, maxWeightGrams: null, transitMinDays: null, transitMaxDays: null };
const method = (methodType: string, change: Partial<ShippingMethod["rules"]> = {}, currencyCode: string | null = "GBP"): ShippingMethod =>
  ({ id: id(20), name: "Standard", methodType, currencyCode, rules: { ...rules, ...change } });

const sent = <T extends { ok: boolean }>(result: T) => {
  assert.equal(result.ok, true, JSON.stringify(result));
  return result as Extract<T, { ok: true }>;
};
const refused = (result: { ok: boolean; error?: string }, words: RegExp) => {
  assert.equal(result.ok, false);
  assert.match(result.error ?? "", words);
};

test("what can be done with a shop follows its status", () => {
  const approved = "2026-12-01T00:00:00Z";
  assert.equal(shopMove({ status: "ACTIVE", publishedAt: approved }), "pause");
  assert.equal(shopMove({ status: "PAUSED", publishedAt: approved }), "open");
  // Changed while it was paused: it has to be checked again.
  assert.equal(shopMove({ status: "PAUSED", publishedAt: null }), "submit");
  assert.equal(shopMove({ status: "DRAFT", publishedAt: null }), "submit");
  assert.equal(shopMove({ status: "REJECTED", publishedAt: null }), "submit");
  for (const status of ["PENDING_REVIEW", "SUSPENDED", "CLOSED"]) assert.equal(shopMove({ status, publishedAt: approved }), null);
  assert.equal(shopStatus("ACTIVE").label, "Open");
  assert.equal(shopStatus("CLOSED").label, "Closed");
});

test("the missing steps are the ones that are not done, the seller's own first", () => {
  const readiness = [
    { key: "SELLER_ACTIVE", ok: false }, { key: "SHIPPING_PROFILE", ok: true }, { key: "RETURNS_POLICY", ok: false }, { key: "SHOP_ACTIVE", ok: false },
  ];
  assert.deepEqual(missingSteps({ readiness }).map((s) => s.key), ["RETURNS_POLICY", "SELLER_ACTIVE"]);
  assert.equal(setupIsDone({ readiness }), false);
  // Approval and payouts don't keep a shop from being sent for review.
  assert.equal(setupIsDone({ readiness: [{ key: "SELLER_ACTIVE", ok: false }, { key: "PAYMENT_ACCOUNT", ok: false }] }), true);
});

test("a shop sends only what changed", () => {
  const stored = shop();
  const start = draftFromShop(stored);
  assert.deepEqual(sent(shopInput(start, stored)), { ok: true, text: null, media: null });
  assert.equal(needsReview({ ...start, name: " Genna Market " }, start), false);

  const renamed = { ...start, name: "Genna Foods", description: "  " };
  assert.equal(needsReview(renamed, start), true);
  assert.deepEqual(sent(shopInput(renamed, stored)), { ok: true, text: { name: "Genna Foods", description: null }, media: null });

  const reordered = { ...start, logo: "", photos: [id(12), id(11), id(12)] };
  assert.deepEqual(sent(shopInput(reordered, stored)).media, { logoMediaId: null, coverMediaId: null, galleryMediaIds: [id(12), id(11)] });
});

test("a shop refuses odd names and photos", () => {
  const stored = shop();
  const start = draftFromShop(stored);
  refused(shopInput({ ...start, name: " " }, stored), /name/);
  refused(shopInput({ ...start, name: "x".repeat(161) }, stored), /160/);
  refused(shopInput({ ...start, description: "x".repeat(4001) }, stored), /4,000/);
  refused(shopInput({ ...start, photos: Array.from({ length: 9 }, (_, i) => id(30 + i)) }, stored), /8 photos/);
  for (const odd of [null, "x", {}, { ...start, photos: ["../x"] }, { ...start, logo: "../x" }, { ...start, photos: "x" }]) refused(shopInput(odd, stored), /Reload/);
  // The app may have saved more; they stay until someone removes them.
  const many = shop({ gallery: Array.from({ length: 10 }, (_, i) => ({ mediaId: id(30 + i), url: null })) });
  assert.equal(sent(shopInput({ ...draftFromShop(many), name: "New" }, many)).media, null);
});

test("the sending address and parcel come back as they were saved", () => {
  const draft = draftFromDispatch(profile, id(9), true);
  assert.deepEqual([draft.countryId, draft.weight, draft.length, draft.width, draft.minDays], [id(2), "0.5", "30.5", "", "0"]);
  const { input, showTown } = sent(dispatchInput(draft));
  assert.equal(showTown, true);
  assert.deepEqual(input, {
    origin: { countryId: id(2), line1: "1 High Street", line2: null, city: "London", region: null, postalCode: "E1 1AA" },
    handlingMinDays: 0, handlingMaxDays: 2, defaultWeightGrams: 500, defaultLengthMm: 305, defaultWidthMm: null, defaultHeightMm: null,
  });
  assert.equal(draftFromDispatch(null, id(9), false).countryId, id(9));
  assert.equal(addressLines(profile), "1 High Street, London, E1 1AA, United Kingdom");
});

test("the sending address refuses what can't be right", () => {
  const draft = draftFromDispatch(profile, id(9), true);
  refused(dispatchInput({ ...draft, countryId: "" }), /country/);
  refused(dispatchInput({ ...draft, city: " " }), /street and the city/);
  refused(dispatchInput({ ...draft, maxDays: "61" }), /up to 60/);
  refused(dispatchInput({ ...draft, minDays: "" }), /up to 60/);
  refused(dispatchInput({ ...draft, minDays: "3" }), /can't be shorter/);
  refused(dispatchInput({ ...draft, weight: "0" }), /kilograms/);
  refused(dispatchInput({ ...draft, height: "1.25" }), /centimetres/);
  refused(dispatchInput({ ...draft, showTown: "yes" }), /Reload/);
  refused(dispatchInput(null), /Reload/);
});

test("an area needs a name and countries", () => {
  assert.deepEqual(sent(areaInput({ name: " Europe ", countryIds: [id(1), id(1), id(2)] })).input, { name: "Europe", countryIds: [id(1), id(2)] });
  refused(areaInput({ name: "", countryIds: [id(1)] }), /name/);
  refused(areaInput({ name: "Europe", countryIds: [] }), /at least one/);
  refused(areaInput({ name: "Europe", countryIds: ["x"] }), /Reload/);
  assert.equal(countryList([]), "");
  assert.equal(countryList(["France"]), "France");
  assert.equal(countryList(["France", "Germany"]), "France and Germany");
  assert.equal(countryList(["A", "B", "C", "D"]), "A, B, C and D");
  assert.equal(countryList(["A", "B", "C", "D", "E"]), "A, B, C and 2 more");
});

test("each kind of delivery sends only its own amounts", () => {
  const filled = { name: "Standard", kind: "FLAT_RATE", price: "4.99", perKg: "1.50", freeFrom: "50", heaviest: "20", minDays: "2", maxDays: "4" };
  const of = (change: Partial<typeof filled>) => sent(methodInput({ ...filled, ...change }, "GBP")).input;
  const days = { transitMinDays: 2, transitMaxDays: 4 };
  assert.deepEqual(of({}), { name: "Standard", methodType: "FLAT_RATE", currencyCode: "GBP", rules: { ...rules, ...days, baseRateMinor: 499 } });
  assert.deepEqual(of({ kind: "WEIGHT_BASED" }).rules, { ...rules, ...days, baseRateMinor: 499, perKgRateMinor: 150, maxWeightGrams: 20_000 });
  assert.deepEqual(of({ kind: "FREE_ABOVE_THRESHOLD" }).rules, { ...rules, ...days, baseRateMinor: 499, freeAboveMinor: 5000 });
  assert.deepEqual(of({ kind: "EXTERNAL_CARRIER", price: "0" }).rules, { ...rules, ...days, baseRateMinor: 0 });
  // The server keeps the days next to a price.
  assert.deepEqual(of({ kind: "FREE" }), { name: "Standard", methodType: "FREE", currencyCode: null, rules: { ...rules, ...days, baseRateMinor: 0 } });
  assert.deepEqual(of({ kind: "FREE", minDays: "", maxDays: "" }).rules, rules);
  assert.deepEqual(of({ kind: "SHIPPO_CALCULATED" }), { name: "Standard", methodType: "SHIPPO_CALCULATED", currencyCode: null, rules });
  assert.equal((sent(methodInput({ ...filled, price: "500" }, "JPY")).input.rules as typeof rules).baseRateMinor, 500);
});

test("delivery refuses missing prices and odd days", () => {
  const draft = { name: "Standard", kind: "FLAT_RATE", price: "4.99", perKg: "", freeFrom: "", heaviest: "", minDays: "", maxDays: "" };
  refused(methodInput({ ...draft, name: "" }, "GBP"), /name/);
  refused(methodInput({ ...draft, price: "" }, "GBP"), /like 4\.99/);
  refused(methodInput({ ...draft, price: "4.99" }, "JPY"), /whole number/);
  refused(methodInput({ ...draft, kind: "WEIGHT_BASED" }, "GBP"), /each kilogram/);
  refused(methodInput({ ...draft, kind: "FREE_ABOVE_THRESHOLD", freeFrom: "0" }, "GBP"), /which amount/);
  refused(methodInput({ ...draft, kind: "WEIGHT_BASED", perKg: "1", heaviest: "heavy" }, "GBP"), /heaviest/);
  refused(methodInput({ ...draft, minDays: "2" }, "GBP"), /both/);
  refused(methodInput({ ...draft, minDays: "1.5", maxDays: "2" }, "GBP"), /whole number/);
  refused(methodInput({ ...draft, minDays: "5", maxDays: "2" }, "GBP"), /can't be shorter/);
  refused(methodInput({ ...draft, kind: "PIGEON" }, "GBP"), /Reload/);
  refused(methodInput(undefined, "GBP"), /Reload/);
});

test("a saved method fills the form and reads as buyers pay it", () => {
  const weight = method("WEIGHT_BASED", { baseRateMinor: 300, perKgRateMinor: 150, maxWeightGrams: 2500, transitMinDays: 2, transitMaxDays: 4 });
  assert.deepEqual(draftFromMethod(weight, "USD"), {
    name: "Standard", kind: "WEIGHT_BASED", price: "3.00", perKg: "1.50", freeFrom: "", heaviest: "2.5", minDays: "2", maxDays: "4",
  });
  assert.equal(methodPrice(weight, "USD"), "£3.00 and £1.50 for each kg begun");
  assert.equal(methodDays(weight), "2 to 4 days");
  assert.equal(methodPrice(method("FLAT_RATE", { baseRateMinor: 499 }), "USD"), "£4.99");
  assert.equal(methodPrice(method("FREE_ABOVE_THRESHOLD", { baseRateMinor: 499, freeAboveMinor: 5000 }), "USD"), "£4.99, free from £50.00");
  // The app allows one without a price for smaller orders; the form asks for it.
  assert.equal(methodPrice(method("FREE_ABOVE_THRESHOLD", { freeAboveMinor: 5000 }), "USD"), "Only for orders from £50.00, free");
  assert.equal(methodPrice(method("FREE", { baseRateMinor: 0 }, null), "GBP"), "Free");
  assert.equal(methodPrice(method("EXTERNAL_CARRIER", { baseRateMinor: 0 }, null), "GBP"), "Free");
  assert.equal(methodPrice(method("SHIPPO_CALCULATED", {}, null), "GBP"), "Live prices");
  assert.equal(methodDays(method("FREE")), null);
  assert.equal(daysText(1, 1), "1 day");
});

test("a method is only found in its own area", () => {
  const zones = [{ id: id(1), name: "UK", countries: [], methods: [method("FREE")] }, { id: id(2), name: "EU", countries: [], methods: [] }];
  assert.equal(findMethod(zones, id(1), id(20))?.name, "Standard");
  assert.equal(findMethod(zones, id(2), id(20)), null);
  assert.equal(findMethod(zones, "x", "y"), null);
});

test("a shop can be in the seller's own communities and the ones it is in already", () => {
  const [main, second, third, colleagues] = ["1", "2", "3", "4"].map((n) => `${n.repeat(8)}-0000-4000-8000-000000000000`);
  const mine = [main, second, third].map((id): MyCommunity => ({
    communityId: id, communityName: id[0], destinationCountryId: "c", accessType: id === main ? "DEFAULT" : "ORIGIN_EXTENDED",
  }));
  const stored = [{ communityId: colleagues, name: "4", home: true }, { communityId: second, name: "2", home: false }];
  const free = communityChoices(mine, stored, false);
  assert.deepEqual(free.map((c) => [c.name, c.blocked, c.canBeHome, c.member]), [
    ["1", null, true, true], ["2", null, false, true], ["3", "PREMIUM", false, true], ["4", null, true, false],
  ]);
  const premium = communityChoices(mine, stored, true);
  assert.deepEqual(premium.map((c) => [c.blocked, c.canBeHome]), [[null, true], [null, true], [null, true], [null, true]]);

  const start = draftFromCommunities(stored);
  assert.deepEqual(start, { chosen: [colleagues, second], home: colleagues });
  assert.deepEqual(toggleCommunity(start, main, true), { chosen: [colleagues, second, main], home: colleagues });
  assert.deepEqual(toggleCommunity(start, colleagues, false), { chosen: [second], home: "" });
  assert.deepEqual(communitiesInput(start), { ok: true, input: { communityIds: [colleagues, second], homeCommunityId: colleagues } });
  assert.deepEqual(communitiesInput({ chosen: [], home: "" }), { ok: true, input: { communityIds: [], homeCommunityId: null } });
  assert.equal(communitiesInput({ chosen: [second], home: main }).ok, false);
  assert.equal(communitiesInput({ chosen: ["../x"], home: "" }).ok, false);
  assert.equal(communitiesInput({ chosen: "x" }).ok, false);
  const eleven = Array.from({ length: 11 }, (_, i) => `${String(i).padStart(8, "0")}-0000-4000-8000-000000000000`);
  assert.equal(communitiesInput({ chosen: eleven, home: "" }).ok, false);
});

test("rules have an address and need words", () => {
  assert.equal(shopRule("returns")?.type, "RETURNS");
  assert.equal(shopRule("constructor"), null);
  assert.deepEqual(ruleText("  30 days \n"), { ok: true, text: "30 days" });
  refused(ruleText(" "), /Write something/);
  refused(ruleText({}), /Write something/);
  refused(ruleText("x".repeat(20_001)), /20,000/);
});
