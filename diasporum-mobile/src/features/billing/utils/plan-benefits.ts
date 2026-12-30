/** Plan benefits in words. Numbers come from the server, so an admin can change them without a release. */
import type { Ionicons } from "@expo/vector-icons";
import type React from "react";

import { t, type TranslationKey } from "@/core/i18n";
import type { PlanBenefit } from "../types/billing-types";

export interface BenefitLine {
  key: string;
  icon: React.ComponentProps<typeof Ionicons>["name"];
  title: string;
  detail: string;
}

type Copy = { icon: BenefitLine["icon"]; title: TranslationKey; titleOne?: TranslationKey; detail: TranslationKey };

const COPY: Record<string, Copy> = {
  EXTENDED_FEED_POST_PUBLISH: {
    icon: "globe-outline",
    title: "premium.postElsewhere",
    titleOne: "premium.postElsewhereOne",
    detail: "premium.postElsewhereDetail",
  },
  POST_BOOST_FREE: {
    icon: "rocket-outline",
    title: "premium.boost",
    titleOne: "premium.boostOne",
    detail: "premium.boostDetail",
  },
  POST_STATS_BREAKDOWN: { icon: "stats-chart-outline", title: "premium.stats", detail: "premium.statsDetail" },
  MATCHMAKING_SECOND_LOOK: { icon: "arrow-undo-outline", title: "premium.secondLook", detail: "premium.secondLookDetail" },
  MATCHMAKING_EXTRA_FILTERS: { icon: "options-outline", title: "premium.filters", detail: "premium.filtersDetail" },
  MATCHMAKING_PROFILE_BOOST: {
    icon: "flash-outline",
    title: "premium.datingBoost",
    titleOne: "premium.datingBoostOne",
    detail: "premium.datingBoostDetail",
  },
  PREMIUM_BADGE: { icon: "diamond-outline", title: "premium.badge", detail: "premium.badgeDetail" },
};

const PERIODS: Record<string, TranslationKey> = {
  DAY: "premium.perDay",
  WEEK: "premium.perWeek",
  MONTH: "premium.perMonth",
  YEAR: "premium.perYear",
};

/** Features the app has no words for are left out rather than shown as raw keys. */
export function benefitLines(benefits: readonly PlanBenefit[] | undefined): BenefitLine[] {
  const byKey = new Map((benefits ?? []).map((b) => [b.featureKey, b]));
  return Object.entries(COPY).flatMap(([key, copy]) => {
    const benefit = byKey.get(key);
    if (!benefit) return [];
    const period = PERIODS[benefit.resetPeriod ?? ""];
    const params = {
      count: benefit.limit == null ? t("premium.unlimited") : benefit.limit.toLocaleString(),
      period: benefit.limit != null && period ? t(period) : "",
      views: (benefit.settings?.views ?? 0).toLocaleString(),
      days: benefit.settings?.days ?? 0,
      hours: benefit.settings?.hours ?? 0,
    };
    const title = benefit.limit === 1 && copy.titleOne ? copy.titleOne : copy.title;
    return [{ key, icon: copy.icon, title: t(title, params).trim(), detail: t(copy.detail, params) }];
  });
}

export function findBenefit(benefits: readonly PlanBenefit[] | undefined, key: string): PlanBenefit | null {
  return benefits?.find((b) => b.featureKey === key) ?? null;
}
