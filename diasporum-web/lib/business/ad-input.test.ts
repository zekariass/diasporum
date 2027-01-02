import assert from "node:assert/strict";
import { test } from "node:test";
import type { CampaignView, CreativeView } from "../ads/types.ts";
import { amountText, buildAdInput, draftFromCampaign, editableAd, newAdDraft, parseAdDraft, type AdDraft } from "./ad-input.ts";

const ID = (n: number) => `0b6f7a0e-1c2d-4e3f-8a9b-0c1d2e3f4a5${n}`;
const now = new Date("2027-01-02T12:00:00Z");
const rate = { rateMinor: 400, currencyCode: "GBP" };
const source = { type: "SHOP_PRODUCT", id: ID(1) };
const gb = { id: ID(2), name: "United Kingdom" };

const fresh = (change: Partial<AdDraft> = {}): AdDraft => ({
  ...newAdDraft({ title: "Coffee", button: "SHOP_NOW", audience: "DESTINATION_COUNTRY", places: [gb], rate, timezone: "Europe/London", now }), ...change,
});
const creative: CreativeView = {
  id: ID(4), campaignId: ID(3), name: "Coffee", creativeType: "PROMOTED_CONTENT", format: "NATIVE_CARD", headline: "Coffee", primaryText: "Fresh", description: "Kept",
  callToActionCode: "SHOP_NOW", callToActionUrl: null, languageCode: "en", attributes: { a: 1 }, status: "DRAFT", rejectionReason: null, assets: [],
  sourceType: "SHOP_PRODUCT", sourceId: ID(1),
};
const stored: CampaignView = {
  id: ID(3), individualUserId: null, businessAccountId: ID(5), name: "New year", description: "Notes", campaignKind: "MARKETPLACE_AD", objective: "CONVERSIONS",
  pricingModel: "PREPAID_BUDGET", chargeModel: "CPM", bidAmountMinor: 400, currencyCode: "GBP", fixedFeeAmountMinor: null, budgetLimitMinor: 4000, dailyBudgetLimitMinor: 3000,
  startsAt: "2027-01-03T09:00:00Z", endsAt: "2027-01-10T09:00:00Z", timezone: "Europe/London", frequencyCapCount: null, frequencyCapWindowHours: null,
  status: "DRAFT", rejectionReason: null, totalImpressions: 0, totalClicks: 0, totalSpendMinor: 0, fundedMinor: 0, availableMinor: 0, createdAt: "", updatedAt: "",
  placements: ["FEED_BANNER"], targets: [{ id: ID(6), dimension: "ORIGIN_COUNTRY", mode: "INCLUDE", communityId: null, countryId: ID(2), interestId: null }],
  creatives: [creative], benefitFeatureKey: null,
};
const context = { source, stored: null, rate, placements: ["FEED_NATIVE", "MARKETPLACE_NATIVE", "EVENTS_NATIVE"], businessAccountId: ID(5), now };
const build = (draft: AdDraft, more: Partial<Parameters<typeof buildAdInput>[1]> = {}) => buildAdInput(draft, { ...context, ...more });
const ok = (r: ReturnType<typeof build>) => {
  assert.ok(r.ok, r.ok ? "" : r.error);
  return r;
};
const error = (r: ReturnType<typeof build>) => (r.ok ? "" : r.error);

test("a new ad starts with sensible choices and is sent whole", () => {
  const draft = fresh();
  assert.deepEqual([draft.budget, draft.starts, draft.ends], ["40", "2027-01-03T12:00", "2027-01-17T12:00"]);
  const { campaign, ad } = ok(build(fresh({ headline: " Fresh coffee ", text: " " })));
  assert.deepEqual(campaign, {
    businessAccountId: ID(5), name: "Coffee", description: null, campaignKind: "STANDARD", objective: "TRAFFIC", pricingModel: "PREPAID_BUDGET", chargeModel: "CPM",
    budgetLimitMinor: 4000, dailyBudgetLimitMinor: null, startsAt: "2027-01-03T12:00:00.000Z", endsAt: "2027-01-17T12:00:00.000Z", timezone: "Europe/London",
    frequencyCapCount: 4, frequencyCapWindowHours: 24, placements: ["FEED_NATIVE", "MARKETPLACE_NATIVE"], targets: [{ dimension: "DESTINATION_COUNTRY", mode: "INCLUDE", id: ID(2) }],
  });
  assert.deepEqual([ad.headline, ad.primaryText, ad.callToActionCode, ad.source, ad.creativeType], ["Fresh coffee", null, "SHOP_NOW", source, "PROMOTED_CONTENT"]);
  // A place in the app that is switched off is left out.
  assert.deepEqual(ok(build(fresh(), { placements: ["FEED_NATIVE"] })).campaign.placements, ["FEED_NATIVE"]);
});

test("what is missing is said", () => {
  assert.match(error(build(fresh({ headline: " " }))), /headline/);
  assert.match(error(build(fresh({ places: [] }))), /country/);
  assert.match(error(build(fresh({ places: [], audience: "COMMUNITY" }))), /community/);
  assert.match(error(build(fresh({ budget: "abc" }))), /how much/);
  assert.equal(error(build(fresh({ budget: "3.99" }))), "The budget can be from £4.00 to £40,000.00.");
  assert.match(error(build(fresh({ ends: "2027-01-03T11:00" }))), /end after/);
  assert.match(error(build(fresh({ starts: "2026-12-01T11:00", ends: "2027-01-01T11:00" }))), /future/);
  assert.match(error(build(fresh({ button: "BOOK_NOW" }))), /button/);
  assert.match(error(build(fresh(), { source: { type: "JOB_LISTING", id: ID(1) } })), /what to advertise/);
});

test("changing an ad keeps what the form doesn't show", () => {
  const ad = editableAd(stored)!;
  const draft = draftFromCampaign(stored, ad, new Map([[ID(2), "Ethiopia"]]));
  assert.deepEqual([draft.audience, draft.places, draft.budget, draft.starts], ["ORIGIN_COUNTRY", [{ id: ID(2), name: "Ethiopia" }], "40", "2027-01-03T09:00"]);
  const { campaign, ad: saved } = ok(build({ ...draft, budget: "25.50" }, { stored: { campaign: stored, ad } }));
  assert.deepEqual(
    [campaign.description, campaign.campaignKind, campaign.objective, campaign.placements, campaign.frequencyCapCount, campaign.budgetLimitMinor],
    ["Notes", "MARKETPLACE_AD", "CONVERSIONS", ["FEED_BANNER"], null, 2550],
  );
  // The most for one day can't be more than the whole budget.
  assert.equal(campaign.dailyBudgetLimitMinor, 2550);
  assert.deepEqual([saved.description, saved.languageCode, saved.attributes], ["Kept", "en", { a: 1 }]);
});

test("ads made in the app in other ways stay there", () => {
  const no = (change: Partial<CampaignView>) => assert.equal(editableAd({ ...stored, ...change }), null);
  no({ status: "ACTIVE" });
  no({ chargeModel: "CPC" });
  no({ benefitFeatureKey: "POST_BOOST_FREE" });
  no({ creatives: [] });
  no({ creatives: [creative, { ...creative, id: ID(7) }] });
  no({ creatives: [{ ...creative, sourceType: null, sourceId: null }] });
  no({ creatives: [{ ...creative, callToActionUrl: "https://example.test" }] });
  no({ creatives: [{ ...creative, assets: [{ mediaId: ID(8), role: "PRIMARY_IMAGE", displayOrder: 0, url: null }] }] });
  const [target] = stored.targets;
  no({ targets: [target, { ...target, mode: "EXCLUDE" }] });
  no({ targets: [target, { ...target, dimension: "DESTINATION_COUNTRY" }] });
  assert.ok(editableAd({ ...stored, targets: [] }));
  assert.ok(editableAd({ ...stored, status: "REJECTED", creatives: [{ ...creative, status: "ARCHIVED" }, creative] }));
});

test("forms from the browser are checked", () => {
  const draft = fresh();
  assert.deepEqual(parseAdDraft(draft)?.places, [{ id: ID(2), name: "" }]);
  assert.equal(parseAdDraft(null), null);
  assert.equal(parseAdDraft({ ...draft, budget: 40 }), null);
  assert.equal(parseAdDraft({ ...draft, audience: "INTEREST" }), null);
  assert.equal(parseAdDraft({ ...draft, places: [{ id: "../x" }] }), null);
  assert.equal(parseAdDraft({ ...draft, places: [null] }), null);
  assert.equal(parseAdDraft({ ...draft, places: Array(21).fill(gb) }), null);
});

test("amounts as typed", () => {
  assert.equal(amountText(4000, "GBP"), "40");
  assert.equal(amountText(1250, "GBP"), "12.50");
  assert.equal(amountText(500, "JPY"), "500");
});
