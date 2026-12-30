import { summariseSubscription } from "@/features/billing/utils/subscription-summary";
import type { PurchasedPrice, SubscriptionView } from "@/features/billing/types/billing-types";

const sub = (over: Partial<SubscriptionView> = {}) =>
  ({
    planKey: "SILVER",
    planDisplayName: "Premium",
    status: "ACTIVE",
    billingArrangement: "RECURRING",
    cancelAtPeriodEnd: false,
    currentPeriodEnd: "2027-01-04T12:00:00Z",
    ...over,
  }) as SubscriptionView;

const price: PurchasedPrice = {
  planDisplayName: "Premium",
  amount: 9,
  currencyCode: "GBP",
  billingInterval: "MONTH",
  intervalCount: 3,
};

describe("summariseSubscription", () => {
  it("claims no paid plan without one", () => {
    expect(summariseSubscription(null, null)).toMatchObject({ active: false, planName: null, title: "Free plan" });
    expect(summariseSubscription(sub({ status: "EXPIRED" }), price).active).toBe(false);
    expect(summariseSubscription(sub({ planKey: "FREE" }), null).active).toBe(false);
  });

  it("only says 'renews' when the provider will renew it", () => {
    expect(summariseSubscription(sub(), price).subtitle).toMatch(/^Renews .*every 3 months$/);
    expect(summariseSubscription(sub({ billingArrangement: "PREPAID" }), price).subtitle).toMatch(
      /^Ends .*for 3 months$/,
    );
    expect(summariseSubscription(sub({ cancelAtPeriodEnd: true }), null).subtitle).toMatch(/^Ends /);
  });

  it("does not treat an unpaid renewal as active", () => {
    const summary = summariseSubscription(sub({ status: "PAST_DUE" }), null);
    expect(summary).toMatchObject({ active: false, title: "Premium · Payment due" });
  });
});
