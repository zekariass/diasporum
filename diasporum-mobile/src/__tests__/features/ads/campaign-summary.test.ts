import type { CampaignView } from "@/features/ads/types/advertiser-types";
import {
  budgetLine,
  campaignMeta,
  changeLabel,
  matchesHomeFilter,
  spentFraction,
} from "@/features/ads/utils/campaign-summary";

const campaign = (over: Partial<CampaignView> = {}) =>
  ({
    status: "ACTIVE",
    pricingModel: "PREPAID_BUDGET",
    chargeModel: "CPM",
    currencyCode: "GBP",
    budgetLimitMinor: 15000,
    fixedFeeAmountMinor: null,
    totalSpendMinor: 8400,
    startsAt: "2026-12-01T00:00:00Z",
    endsAt: "2026-12-11T00:00:00Z",
    rejectionReason: null,
    targets: [],
    creatives: [],
    ...over,
  }) as unknown as CampaignView;

const now = new Date("2026-12-05T00:00:00Z");

describe("campaign summaries", () => {
  it("says what was spent and how long is left", () => {
    expect(budgetLine(campaign(), now)).toMatch(/84\.00 of .*150\.00 spent · 6 days left/);
    expect(budgetLine(campaign({ status: "PENDING_PAYMENT" }), now)).toMatch(/starts after payment$/);
    expect(budgetLine(campaign({ status: "REJECTED", rejectionReason: "claims need evidence" }), now))
      .toBe("Rejected: claims need evidence");
    expect(spentFraction(campaign())).toBeCloseTo(0.56);
  });

  it("uses the fixed fee as the budget of a fixed-fee campaign", () => {
    const fixed = campaign({ pricingModel: "FIXED_FEE", chargeModel: "FLAT", budgetLimitMinor: null, fixedFeeAmountMinor: 21000, totalSpendMinor: 21000, status: "COMPLETED" });
    expect(budgetLine(fixed, now)).toMatch(/210\.00 of .*210\.00 spent · ended/);
    expect(spentFraction(fixed)).toBe(1);
  });

  it("names the first included community and counts the rest", () => {
    const meta = campaignMeta(
      campaign({
        targets: ["a", "b", "c"].map((id) => ({ id, dimension: "COMMUNITY", mode: "INCLUDE", communityId: id, countryId: null, interestId: null })),
      }),
      { a: "Ethiopians in the UK" },
    );
    expect(meta).toBe("CPM · Ethiopians in the UK +2 · No creative");
  });

  it("compares only with a period that had something", () => {
    expect(changeLabel(112, 100)).toBe("+12% vs previous 7 days");
    expect(changeLabel(5, 0)).toBeNull();
    expect(matchesHomeFilter(campaign({ status: "CANCELLED" }), "ENDED")).toBe(true);
  });
});
