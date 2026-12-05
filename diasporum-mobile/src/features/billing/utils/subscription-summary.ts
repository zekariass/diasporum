import type { PurchasedPrice, SubscriptionView } from "../types/billing-types";
import { formatAmount, formatInterval, humanizeKey } from "./billing-format";

export interface SubscriptionSummary {
  /** A paid plan that currently grants its features. */
  active: boolean;
  planName: string | null;
  title: string;
  subtitle: string;
  action: string;
}

const STATUS_LABEL: Record<string, string> = {
  ACTIVE: "Active",
  TRIALING: "Trial",
  PAST_DUE: "Payment due",
  PAUSED: "Paused",
};

function shortDate(iso: string | null): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? null
    : date.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

/** "£3.99/month" when the provider renews it; "£9.00 for 3 months" when prepaid. */
function priceLabel(price: PurchasedPrice, renews: boolean): string {
  const amount = formatAmount(price.amount, price.currencyCode);
  if (price.billingInterval === "NONE") return amount;
  const term = formatInterval(price.billingInterval, price.intervalCount);
  if (!renews) return `${amount} for ${term}`;
  return price.intervalCount === 1 ? `${amount}/${price.billingInterval.toLowerCase()}` : `${amount} every ${term}`;
}

export function summariseSubscription(
  sub: SubscriptionView | null,
  price: PurchasedPrice | null,
): SubscriptionSummary {
  if (!sub || sub.planKey === "FREE" || !STATUS_LABEL[sub.status]) {
    return { active: false, planName: null, title: "Free plan", subtitle: "See what a paid plan adds", action: "View" };
  }
  const planName = price?.planDisplayName ?? humanizeKey(sub.planKey);
  const renews = sub.billingArrangement === "RECURRING" && !sub.cancelAtPeriodEnd;
  const end = shortDate(sub.currentPeriodEnd);
  const subtitle = [
    end ? `${renews ? "Renews" : "Ends"} ${end}` : null,
    price ? priceLabel(price, renews) : null,
  ]
    .filter(Boolean)
    .join(" · ");
  return {
    active: sub.status === "ACTIVE" || sub.status === "TRIALING",
    planName,
    title: `${planName} · ${STATUS_LABEL[sub.status]}`,
    subtitle: subtitle || "Manage your plan",
    action: "Manage",
  };
}
