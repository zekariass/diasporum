/** What a plan contains, in words, and how its terms compare. */
import { benefitLines, findBenefit } from "@/features/billing/utils/plan-benefits";
import { byTerm, perMonth, savingPercent, termName } from "@/features/billing/utils/plan-terms";
import type { BillingOption, PlanBenefit } from "@/features/billing/types/billing-types";

const benefit = (over: Partial<PlanBenefit>): PlanBenefit => ({
  featureKey: "POST_BOOST_FREE",
  limit: 1,
  resetPeriod: "MONTH",
  quotaScope: "ACCOUNT",
  remaining: 1,
  settings: { views: 2000, days: 3 },
  ...over,
});
const option = (over: Partial<BillingOption>): BillingOption => ({
  planKey: "SILVER",
  planDisplayName: "Premium",
  planId: "plan",
  priceId: "p",
  amount: 5,
  currencyCode: "GBP",
  billingInterval: "MONTH",
  intervalCount: 1,
  billingArrangement: "RECURRING",
  providerKey: "REVENUECAT",
  providerDisplayName: "App Store",
  methods: [],
  requiresManualVerification: false,
  ...over,
});

describe("benefitLines", () => {
  it("writes the server's own numbers", () => {
    const [one] = benefitLines([benefit({})]);
    expect(one.title).toBe("1 free post boost a month");
    expect(one.detail).toBe("Each shown about 2,000 times over 3 days");
    const [three] = benefitLines([benefit({ limit: 3, resetPeriod: "WEEK", settings: { views: 500, days: 1 } })]);
    expect(three.title).toBe("3 free post boosts a week");
    expect(three.detail).toContain("500");
  });

  it("leaves out features the app has no words for", () => {
    expect(benefitLines([benefit({ featureKey: "SOMETHING_NEW" })])).toEqual([]);
    expect(benefitLines(undefined)).toEqual([]);
    expect(findBenefit([benefit({})], "PREMIUM_BADGE")).toBeNull();
  });
});

describe("plan terms", () => {
  const monthly = option({});
  const yearly = option({ priceId: "y", billingInterval: "YEAR", amount: 48 });

  it("works out what yearly saves", () => {
    expect(savingPercent(yearly, [monthly, yearly])).toBe(20);
    expect(perMonth(yearly)).toBe(4);
    expect(savingPercent(monthly, [monthly, yearly])).toBe(0);
  });

  it("claims no saving when there is none, or nothing to compare with", () => {
    expect(savingPercent(option({ billingInterval: "YEAR", amount: 60 }), [monthly])).toBe(0);
    expect(savingPercent(yearly, [yearly])).toBe(0);
    expect(savingPercent(yearly, [option({ currencyCode: "EUR" }), yearly])).toBe(0);
  });

  it("puts monthly first", () => {
    expect(byTerm([yearly, monthly]).map(termName)).toEqual(["Monthly", "Yearly"]);
  });
});
