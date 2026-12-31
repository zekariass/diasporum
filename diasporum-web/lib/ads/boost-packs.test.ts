import assert from "node:assert/strict";
import { test } from "node:test";
import { boostPackError, checkPack, packWorth } from "./boost-packs.ts";
import type { RateCardView } from "./types.ts";

const raw = { views: "5,000", days: "7", storeProductId: " boost_5k ", active: true };

test("checkPack reads a pack and refuses impossible ones", () => {
  assert.deepEqual(checkPack(raw), { ok: true, value: { views: 5000, days: 7, storeProductId: "boost_5k", active: true } });
  for (const bad of [{ views: "" }, { views: "99" }, { views: "1.5" }, { days: "31" }, { days: "" }, { storeProductId: "two words" }, { storeProductId: "" }]) {
    assert.equal(checkPack({ ...raw, ...bad }).ok, false);
  }
});

test("packWorth uses the active global price per 1,000 views", () => {
  const card = (over: Partial<RateCardView>) =>
    ({ countryId: null, chargeModel: "CPM", rateMinor: 500, currencyCode: "USD", active: true, ...over }) as RateCardView;
  assert.deepEqual(packWorth({ views: 5000 }, [card({ countryId: "et", rateMinor: 1 }), card({})]), { amountMinor: 2500, currencyCode: "USD" });
  assert.equal(packWorth({ views: 5000 }, [card({ active: false }), card({ chargeModel: "CPC" })]), null);
});

test("known codes never show the raw message", () => {
  assert.ok(!boostPackError("AD_BOOST_PACK_DUPLICATE", "raw").includes("raw"));
});
