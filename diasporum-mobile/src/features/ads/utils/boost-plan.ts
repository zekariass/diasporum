/** The choices and sums behind the boost screen. Money is in minor units throughout. */
import { t } from "@/core/i18n";
import type { BoostAudience, BoostOptions } from "../types/advertiser-types";
import { formatMinor } from "./ad-money";

export type BoostPayment = "FREE" | "PAID";

const VIEWS_PRESETS = [1000, 2000, 5000];

export function viewsFor(budgetMinor: number, rateMinor: number | null): number {
  return rateMinor && budgetMinor > 0 ? Math.floor((budgetMinor * 1000) / rateMinor) : 0;
}

export interface BudgetPreset {
  minor: number;
  label: string;
  reach: string;
}

/** Amounts follow the market's own price, so they make sense in every currency. */
export function budgetPresets(options: BoostOptions): BudgetPreset[] {
  const { rateMinor, currencyCode } = options;
  if (!rateMinor || !currencyCode) return [];
  return VIEWS_PRESETS.map((views) => {
    const minor = Math.ceil((views * rateMinor) / 1000);
    return {
      minor,
      label: formatMinor(minor, currencyCode),
      reach: t("boost.budgetViews", { count: views.toLocaleString() }),
    };
  });
}

/** The ways this member can pay for this boost, best first. `canPayHere`: this app may take payment for ads. */
export function boostPayments(options: BoostOptions, canPayHere: boolean): BoostPayment[] {
  const free = options.free.included && options.free.remaining !== 0 && options.rateMinor != null;
  return [...(free ? (["FREE"] as const) : []), ...(canPayHere && options.paidAvailable ? (["PAID"] as const) : [])];
}

/** Wider audiences only show when they really are wider than the post's own community. */
export function boostAudiences(options: BoostOptions): BoostAudience[] {
  return options.audiences.filter((a) => a.key === "COMMUNITY" || a.communities > 1);
}

export function audienceTitle(audience: BoostAudience): string {
  switch (audience.key) {
    case "COMMUNITY":
      return audience.name;
    case "ORIGIN":
      return t("boost.everyoneFrom", { name: audience.name });
    case "COUNTRY":
      return t("boost.everyoneIn", { name: audience.name });
  }
}

export function audienceDetail(audience: BoostAudience): string {
  const members = audience.members.toLocaleString();
  return audience.communities > 1
    ? t("boost.reach", { communities: audience.communities.toLocaleString(), members })
    : t(audience.members === 1 ? "boost.reachOneMember" : "boost.reachOne", { members });
}
