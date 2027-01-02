import assert from "node:assert/strict";
import { test } from "node:test";
import { adKinds, amountBuys, amountChoices, amountLimits, audiencePlaces, audienceText, campaignStatus, clickShare, metricRange, metricSeries, priceText } from "./ads.ts";

const names = new Map([["et", "Ethiopia"], ["gb", "United Kingdom"], ["c1", "Ethiopians in the UK"], ["c2", "Eritreans in the UK"]]);
const community = (id: string, mode = "INCLUDE") => ({ dimension: "COMMUNITY" as const, mode, communityId: id, countryId: null });
const origin = (id: string) => ({ dimension: "ORIGIN_COUNTRY" as const, mode: "INCLUDE", communityId: null, countryId: id });
const living = (id: string) => ({ dimension: "DESTINATION_COUNTRY" as const, mode: "INCLUDE", communityId: null, countryId: id });

test("who sees an ad, in words", () => {
  assert.equal(audienceText([living("gb")], names), "Everyone in the United Kingdom");
  assert.equal(audienceText([origin("et")], names), "Everyone from Ethiopia");
  assert.equal(audienceText([community("c1")], names), "Ethiopians in the UK");
  assert.equal(audienceText([community("c1"), community("c2")], names), "Ethiopians in the UK and Eritreans in the UK");
  assert.equal(audienceText([community("c1"), community("c2"), community("c3")], names), "Ethiopians in the UK and 2 more");
  // Ads made in the app can ask for both, and leave places out.
  assert.equal(audienceText([origin("et"), living("gb")], names), "Everyone from Ethiopia, living in the United Kingdom");
  assert.equal(audienceText([community("c1"), living("gb")], names), "Ethiopians in the UK, only people in the United Kingdom");
  assert.equal(audienceText([community("c9")], names), "a community");
  assert.equal(audienceText([community("c1", "EXCLUDE")], names), "Not chosen yet");
  assert.deepEqual(audiencePlaces([community("c1"), community("c2"), community("c3"), origin("et"), living("gb")]), { communities: ["c1", "c2"], countries: ["et", "gb"] });
});

test("only a person can advertise a post", () => {
  assert.deepEqual(adKinds(false).map((k) => k.kind), ["product", "event", "business"]);
  assert.equal(adKinds(true).length, 4);
});

test("status, clicks and price", () => {
  const now = new Date("2027-01-02T12:00:00Z");
  assert.equal(campaignStatus({ status: "ACTIVE", startsAt: "2027-01-01T00:00:00Z" }, now).label, "Running");
  assert.equal(campaignStatus({ status: "ACTIVE", startsAt: "2027-01-03T00:00:00Z" }, now).label, "Starts soon");
  assert.equal(clickShare({ totalImpressions: 6240, totalClicks: 187 }), "3.0% of views");
  assert.equal(clickShare({ totalImpressions: 0, totalClicks: 0 }), null);
  const price = (chargeModel: "CPM" | "CPC" | "FLAT", bidAmountMinor: number | null, fixedFeeAmountMinor: number | null = null) =>
    priceText({ chargeModel, bidAmountMinor, fixedFeeAmountMinor, currencyCode: "GBP" });
  assert.equal(price("CPM", 400), "£4.00 per 1,000 views");
  assert.equal(price("CPC", 40), "£0.40 per click");
  assert.equal(price("FLAT", null, 5600), "£56.00 for the whole time");
});

test("a campaign's days, compared with as many before", () => {
  // Already the 3rd in Nairobi.
  const range = metricRange(7, "Africa/Nairobi", new Date("2027-01-02T22:00:00Z"));
  assert.deepEqual(range, { from: "2026-12-21", to: "2027-01-03" });
  const rows = [
    { date: "2027-01-03", impressions: 5, clicks: 1 }, { date: "2027-01-03", impressions: 7, clicks: 0 },
    { date: "2026-12-28", impressions: 2, clicks: 0 }, { date: "2026-12-27", impressions: 9, clicks: 0 },
  ];
  const series = metricSeries(rows, 7, range.to, (r) => r.impressions);
  assert.equal(series.byDay.length, 7);
  assert.equal(series.byDay[0].date, "2026-12-28");
  assert.deepEqual([series.total, series.previousTotal, series.byDay[6].value, series.byDay[1].value], [14, 9, 12, 0]);
});

test("what money buys", () => {
  assert.equal(amountBuys(4000, "CPM", 400), "About 10,000 views");
  assert.equal(amountBuys(40, "CPC", 40), "About 1 click");
  assert.equal(amountBuys(4000, "FLAT", null), null);
  const cpm = amountLimits("CPM", 400);
  assert.deepEqual(cpm, { min: 400, max: 4_000_000 });
  assert.deepEqual(amountChoices("CPM", 400, cpm), [2000, 4000, 8000]);
  assert.deepEqual(amountChoices("CPM", 400, cpm, 4000), [2000, 4000, 8000]);
  assert.deepEqual(amountChoices("CPM", 400, cpm, 2500), [2000, 2500, 4000, 8000]);
  // Less than can be paid by card is left out.
  assert.deepEqual(amountChoices("CPM", 400, cpm, 30), [2000, 4000, 8000]);
  assert.deepEqual(amountChoices("CPC", 40, amountLimits("CPC", 40)), [2000, 4000, 8000]);
  // A fixed fee, or a boost that can only be paid as agreed.
  assert.deepEqual(amountChoices("FLAT", null, { min: 5600, max: 5600 }, 5600), [5600]);
  assert.deepEqual(amountChoices("CPM", 400, { min: 1, max: 1200 }, 1200), [1200]);
});
