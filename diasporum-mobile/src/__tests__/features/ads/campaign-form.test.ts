import {
  billableDays,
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

const NOW = new Date(2026, 10, 17, 10, 0, 0);

function valid(over: Partial<CampaignFormState> = {}): CampaignFormState {
  return {
    ...emptyCampaignForm(NOW),
    name: "Diwali offers",
    timezone: "UTC",
    targets: [{ dimension: "COMMUNITY", mode: "INCLUDE", id: "k1" }],
    ...over,
  };
}

function prepaid(over: Partial<CampaignFormState> = {}): CampaignFormState {
  return valid({
    pricingModel: "PREPAID_BUDGET",
    chargeModel: "CPM",
    budget: "100.50",
    ...over,
  });
}

describe("emptyCampaignForm", () => {
  it("defaults to a fixed-fee week in the feed", () => {
    const form = emptyCampaignForm(NOW, "acct");
    expect(form.pricingModel).toBe("FIXED_FEE");
    expect(form.chargeModel).toBe("FLAT");
    expect(form.startDate).toBe("2026-11-17");
    expect(form.endDate).toBe("2026-11-24");
    expect(form.placements).toEqual(["FEED_NATIVE"]);
    expect(form.businessAccountId).toBe("acct");
  });
});

describe("validateCampaignForm", () => {
  it("accepts a complete fixed-fee form", () => {
    expect(validateCampaignForm(valid(), NOW)).toEqual({});
  });

  it("requires name, placement and a geographic include", () => {
    const errors = validateCampaignForm(
      valid({ name: " ", placements: [], targets: [] }),
      NOW,
    );
    expect(Object.keys(errors).sort()).toEqual(["name", "placements", "targets"]);
  });

  it("does not count interest-only or exclude-only rules as geographic targeting", () => {
    const errors = validateCampaignForm(
      valid({
        targets: [
          { dimension: "INTEREST", mode: "INCLUDE", id: "i1" },
          { dimension: "COMMUNITY", mode: "EXCLUDE", id: "k1" },
        ],
      }),
      NOW,
    );
    expect(errors.targets).toBeDefined();
  });

  it("requires a budget for prepaid delivery, and a daily limit within budget", () => {
    expect(validateCampaignForm(prepaid({ budget: "" }), NOW).budget).toBeDefined();
    expect(validateCampaignForm(prepaid({ budget: "0" }), NOW).budget).toBeDefined();
    const errors = validateCampaignForm(prepaid({ chargeModel: "CPC", budget: "50", dailyBudget: "60" }), NOW);
    expect(errors.dailyBudget).toMatch(/more than the total budget/);
  });

  it("rejects amounts with too many decimals for the market currency", () => {
    expect(validateCampaignForm(prepaid({ budget: "10.505" }), NOW, "GBP").budget).toBeDefined();
    expect(validateCampaignForm(prepaid({ budget: "10.5" }), NOW, "GBP").budget).toBeUndefined();
  });

  it("requires end after start and rejects a schedule that already ended", () => {
    expect(
      validateCampaignForm(
        valid({ startDate: "2026-11-20", startTime: "10:00", endDate: "2026-11-20", endTime: "10:00" }),
        NOW,
      ).endDate,
    ).toMatch(/after the start/);
    expect(
      validateCampaignForm(valid({ startDate: "2026-11-01", endDate: "2026-11-16" }), NOW).endDate,
    ).toMatch(/already passed/);
  });

  it("requires both frequency-cap fields within 168 hours", () => {
    const cap = (frequencyCapCount: string, frequencyCapWindowHours: string) =>
      validateCampaignForm(valid({ frequencyCapCount, frequencyCapWindowHours }), NOW);
    expect(cap("3", "").frequencyCapWindowHours).toBeDefined();
    expect(cap("", "24").frequencyCapCount).toBeDefined();
    expect(cap("", "")).toEqual({});
    expect(cap("3", "200").frequencyCapWindowHours).toBeDefined();
    expect(cap("3", "24")).toEqual({});
  });
});

describe("toCampaignInput", () => {
  it("maps a fixed-fee form to FIXED_FEE/FLAT with no budget fields or prices", () => {
    const input = toCampaignInput(valid({ startDate: "2026-11-17", startTime: "11:00", endDate: "2026-11-23", endTime: "18:30" }), "GBP");
    expect(input).toMatchObject({
      pricingModel: "FIXED_FEE",
      chargeModel: "FLAT",
      budgetLimitMinor: null,
      dailyBudgetLimitMinor: null,
      campaignKind: "STANDARD",
      frequencyCapCount: 4,
      frequencyCapWindowHours: 24,
    });
    expect(input).not.toHaveProperty("bidAmountMinor");
    expect(input).not.toHaveProperty("fixedFeeAmountMinor");
    expect(input).not.toHaveProperty("currencyCode");
    expect(input.startsAt).toBe("2026-11-17T11:00:00.000Z");
    expect(input.endsAt).toBe("2026-11-23T18:30:00.000Z");
  });

  it("sends no viewer limit when both fields are cleared", () => {
    const input = toCampaignInput(valid({ frequencyCapCount: "", frequencyCapWindowHours: "" }), "GBP");
    expect(input).toMatchObject({ frequencyCapCount: null, frequencyCapWindowHours: null });
  });

  it("maps prepaid budgets in minor units of the market currency", () => {
    const input = toCampaignInput(prepaid({ dailyBudget: "10" }), "GBP");
    expect(input).toMatchObject({
      pricingModel: "PREPAID_BUDGET",
      chargeModel: "CPM",
      budgetLimitMinor: 10050,
      dailyBudgetLimitMinor: 1000,
    });
  });

  it("round-trips through formFromCampaign", () => {
    const form = prepaid({
      chargeModel: "CPC",
      budget: "40.00",
      startDate: "2026-11-18",
      startTime: "09:15",
      endDate: "2026-11-30",
      endTime: "20:45",
      frequencyCapCount: "2",
      frequencyCapWindowHours: "12",
      targets: [
        { dimension: "ORIGIN_COUNTRY", mode: "INCLUDE", id: "et" },
        { dimension: "COMMUNITY", mode: "EXCLUDE", id: "k9" },
      ],
    });
    const input = toCampaignInput(form, "GBP");
    const view = {
      ...input,
      id: "c1",
      currencyCode: "GBP",
      bidAmountMinor: 25,
      fixedFeeAmountMinor: null,
      targets: input.targets.map((target, index) => ({
        id: `t${index}`,
        dimension: target.dimension,
        mode: target.mode,
        communityId: target.dimension === "COMMUNITY" ? target.id : null,
        countryId: target.dimension.endsWith("COUNTRY") ? target.id : null,
        interestId: target.dimension === "INTEREST" ? target.id : null,
      })),
    } as unknown as CampaignView;
    const back = formFromCampaign(view);
    expect(back).toMatchObject({
      pricingModel: "PREPAID_BUDGET",
      chargeModel: "CPC",
      budget: "40.00",
      startDate: "2026-11-18",
      startTime: "09:15",
      endDate: "2026-11-30",
      endTime: "20:45",
      frequencyCapCount: "2",
      frequencyCapWindowHours: "12",
      targets: form.targets,
    });
  });
});

describe("billableDays", () => {
  it("counts each started 24h period, minimum one", () => {
    const base = {
      startDate: "2026-11-20",
      startTime: "10:00",
      endDate: "2026-11-21",
      endTime: "10:00",
    };
    expect(billableDays(valid(base))).toBe(1);
    expect(billableDays(valid({ ...base, endTime: "10:01" }))).toBe(2);
    expect(billableDays(valid({ ...base, endDate: "2026-11-27" }))).toBe(7);
  });

  it("is null while the schedule is incomplete or inverted", () => {
    expect(billableDays(valid({ startDate: "not-a-date" }))).toBeNull();
    expect(
      billableDays(valid({ startDate: "2026-11-21", endDate: "2026-11-20" })),
    ).toBeNull();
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
    let targets = upsertTarget([], { dimension: "COMMUNITY", mode: "INCLUDE", id: "k1" });
    targets = upsertTarget(targets, { dimension: "COMMUNITY", mode: "EXCLUDE", id: "k1" });
    expect(targets).toEqual([{ dimension: "COMMUNITY", mode: "EXCLUDE", id: "k1" }]);
    targets = upsertTarget(targets, { dimension: "ORIGIN_COUNTRY", mode: "INCLUDE", id: "k1" });
    expect(targets).toHaveLength(2);
    expect(removeTarget(targets, "COMMUNITY", "k1")).toEqual([
      { dimension: "ORIGIN_COUNTRY", mode: "INCLUDE", id: "k1" },
    ]);
  });
});
