import {
  emptyCampaignForm,
  formFromCampaign,
  parseDateInput,
  removeTarget,
  toCampaignInput,
  upsertTarget,
  validateCampaignForm,
  type CampaignFormState,
} from "@/features/ads/utils/campaign-form";
import type { CampaignView } from "@/features/ads/types/advertiser-types";

const NOW = new Date(2026, 10, 17, 10, 0, 0); // 17 Nov 2026, local time

function valid(over: Partial<CampaignFormState> = {}): CampaignFormState {
  return {
    ...emptyCampaignForm(NOW, "GBP"),
    name: "Diwali offers",
    fixedFee: "25.00",
    targets: [{ dimension: "COMMUNITY", mode: "INCLUDE", id: "k1" }],
    ...over,
  };
}

describe("emptyCampaignForm", () => {
  it("defaults to a fixed-fee week in the feed starting today", () => {
    const f = emptyCampaignForm(NOW, "GBP", "acct");
    expect(f.pricing).toBe("FIXED_FEE");
    expect(f.startDate).toBe("2026-11-17");
    expect(f.endDate).toBe("2026-11-23");
    expect(f.placements).toEqual(["FEED_NATIVE"]);
    expect(f.businessAccountId).toBe("acct");
  });
});

describe("validateCampaignForm", () => {
  it("accepts a complete fixed-fee form", () => {
    expect(validateCampaignForm(valid(), NOW)).toEqual({});
  });

  it("requires name, fee, placement and a geographic include", () => {
    const e = validateCampaignForm(
      valid({ name: " ", fixedFee: "", placements: [], targets: [] }),
      NOW,
    );
    expect(Object.keys(e).sort()).toEqual(["fixedFee", "name", "placements", "targets"]);
  });

  it("does not count interest-only or exclude-only rules as geographic targeting", () => {
    const e = validateCampaignForm(
      valid({
        targets: [
          { dimension: "INTEREST", mode: "INCLUDE", id: "i1" },
          { dimension: "COMMUNITY", mode: "EXCLUDE", id: "k1" },
        ],
      }),
      NOW,
    );
    expect(e.targets).toBeDefined();
  });

  it("requires bid and budget for CPM/CPC, and a daily limit within budget", () => {
    expect(Object.keys(validateCampaignForm(valid({ pricing: "CPM" }), NOW)).sort()).toEqual([
      "bid",
      "budget",
    ]);
    const e = validateCampaignForm(
      valid({ pricing: "CPC", bid: "0.30", budget: "50", dailyBudget: "60" }),
      NOW,
    );
    expect(e.dailyBudget).toMatch(/more than the total budget/);
  });

  it("rejects amounts with too many decimals", () => {
    expect(validateCampaignForm(valid({ fixedFee: "10.505" }), NOW).fixedFee).toBeDefined();
  });

  it("rejects an end before the start, and a schedule that already ended", () => {
    expect(
      validateCampaignForm(valid({ startDate: "2026-11-20", endDate: "2026-11-19" }), NOW).endDate,
    ).toMatch(/on or after/);
    expect(
      validateCampaignForm(valid({ startDate: "2026-11-01", endDate: "2026-11-16" }), NOW).endDate,
    ).toMatch(/already passed/);
    // Ending today is still valid: the campaign runs until midnight.
    expect(
      validateCampaignForm(valid({ startDate: "2026-11-17", endDate: "2026-11-17" }), NOW).endDate,
    ).toBeUndefined();
  });

  it("requires both frequency-cap fields within 168 hours", () => {
    expect(validateCampaignForm(valid({ frequencyCapCount: "3" }), NOW).frequencyCapWindowHours).toBeDefined();
    expect(
      validateCampaignForm(valid({ frequencyCapCount: "3", frequencyCapWindowHours: "200" }), NOW)
        .frequencyCapWindowHours,
    ).toBeDefined();
    expect(
      validateCampaignForm(valid({ frequencyCapCount: "3", frequencyCapWindowHours: "24" }), NOW),
    ).toEqual({});
  });
});

describe("toCampaignInput", () => {
  it("maps a fixed-fee form to FIXED_FEE/FLAT with whole local days", () => {
    const input = toCampaignInput(valid({ startDate: "2026-11-17", endDate: "2026-11-23" }));
    expect(input).toMatchObject({
      pricingModel: "FIXED_FEE",
      chargeModel: "FLAT",
      fixedFeeAmountMinor: 2500,
      bidAmountMinor: null,
      budgetLimitMinor: null,
      currencyCode: "GBP",
      campaignKind: "STANDARD",
      frequencyCapCount: null,
    });
    expect(input.startsAt).toBe(new Date(2026, 10, 17).toISOString());
    // End is exclusive: midnight after the last day.
    expect(input.endsAt).toBe(new Date(2026, 10, 24).toISOString());
  });

  it("maps CPM with budget and daily limit in minor units", () => {
    const input = toCampaignInput(
      valid({ pricing: "CPM", bid: "5", budget: "100.50", dailyBudget: "10", fixedFee: "99" }),
    );
    expect(input).toMatchObject({
      pricingModel: "PREPAID_BUDGET",
      chargeModel: "CPM",
      bidAmountMinor: 500,
      budgetLimitMinor: 10050,
      dailyBudgetLimitMinor: 1000,
      fixedFeeAmountMinor: null,
    });
  });

  it("round-trips through formFromCampaign", () => {
    const form = valid({
      pricing: "CPC",
      bid: "0.25",
      budget: "40.00",
      startDate: "2026-11-18",
      endDate: "2026-11-30",
      frequencyCapCount: "2",
      frequencyCapWindowHours: "12",
      targets: [
        { dimension: "ORIGIN_COUNTRY", mode: "INCLUDE", id: "et" },
        { dimension: "COMMUNITY", mode: "EXCLUDE", id: "k9" },
      ],
    });
    const input = toCampaignInput(form);
    const view = {
      ...input,
      id: "c1",
      targets: input.targets.map((t, i) => ({
        id: `t${i}`,
        dimension: t.dimension,
        mode: t.mode,
        communityId: t.dimension === "COMMUNITY" ? t.id : null,
        countryId: t.dimension.endsWith("COUNTRY") ? t.id : null,
        interestId: null,
      })),
    } as unknown as CampaignView;
    const back = formFromCampaign(view);
    expect(back).toMatchObject({
      pricing: "CPC",
      bid: "0.25",
      budget: "40.00",
      startDate: "2026-11-18",
      endDate: "2026-11-30",
      frequencyCapCount: "2",
      frequencyCapWindowHours: "12",
      targets: form.targets,
    });
  });
});

describe("helpers", () => {
  it("parses only real calendar dates", () => {
    expect(parseDateInput("2026-02-29")).toBeNull();
    expect(parseDateInput("2026-13-01")).toBeNull();
    expect(parseDateInput("17/11/2026")).toBeNull();
    expect(parseDateInput("2028-02-29")).not.toBeNull();
  });

  it("keeps one rule per audience and switches its mode", () => {
    let t = upsertTarget([], { dimension: "COMMUNITY", mode: "INCLUDE", id: "k1" });
    t = upsertTarget(t, { dimension: "COMMUNITY", mode: "EXCLUDE", id: "k1" });
    expect(t).toEqual([{ dimension: "COMMUNITY", mode: "EXCLUDE", id: "k1" }]);
    // Same id in another dimension is a separate rule.
    t = upsertTarget(t, { dimension: "ORIGIN_COUNTRY", mode: "INCLUDE", id: "k1" });
    expect(t).toHaveLength(2);
    expect(removeTarget(t, "COMMUNITY", "k1")).toEqual([
      { dimension: "ORIGIN_COUNTRY", mode: "INCLUDE", id: "k1" },
    ]);
  });
});
