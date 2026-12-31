/** What Premium adds to dating, in dating settings: a profile boost and a second look at passes. */
import React, { useCallback, useState } from "react";
import { router, useFocusEffect } from "expo-router";

import { ThemedText } from "@/components/themed-text";
import { t } from "@/core/i18n";
import { PremiumTeaser } from "@/features/billing/components/premium-teaser";
import { useMemberBenefits } from "@/features/billing/hooks/use-member-benefits";
import { findBenefit } from "@/features/billing/utils/plan-benefits";
import { TextStyles } from "@/shared/theme/text-styles";
import { DatingGroup, DatingRow, PillButton, RowCard } from "./dating-kit";
import { useMatchmakingApi } from "../hooks/use-matchmaking-api";
import { matchmakingError } from "../services/matchmaking-errors";
import type { ProfileBoostView } from "../types/matchmaking-types";

const until = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" });

function boostSubtitle(boost: ProfileBoostView): string {
  if (boost.activeUntil) return t("datingExtras.boostActive", { time: until(boost.activeUntil) });
  if (boost.remaining === 0) return t("datingExtras.boostNone");
  const detail = t("datingExtras.boostDetail", { hours: boost.hours });
  return boost.remaining == null ? detail : `${detail} · ${t("datingExtras.boostLeft", { count: boost.remaining })}`;
}

export function DatingExtrasSection() {
  const api = useMatchmakingApi();
  const plan = useMemberBenefits();
  const [boost, setBoost] = useState<ProfileBoostView | null>(null);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      let current = true;
      api
        .profileBoost()
        .then((b) => current && setBoost(b))
        .catch(() => {});
      return () => {
        current = false;
      };
    }, [api]),
  );

  if (!plan) return null;
  const secondLook = !!findBenefit(plan.benefits, "MATCHMAKING_SECOND_LOOK");
  const canBoost = !!boost?.included;
  if (!plan.premium && !secondLook && !canBoost) {
    return <PremiumTeaser title={t("datingExtras.teaserTitle")} body={t("datingExtras.teaserBody")} />;
  }
  if (!secondLook && !canBoost) return null;

  const start = async () => {
    setStarting(true);
    setError(null);
    try {
      setBoost(await api.startProfileBoost());
    } catch (cause) {
      setError(matchmakingError(cause, t("datingExtras.boostFailed")));
    } finally {
      setStarting(false);
    }
  };

  return (
    <DatingGroup title={t("datingExtras.group")}>
      {error ? (
        <ThemedText accessibilityRole="alert" style={TextStyles.caption} themeColor="danger">
          {error}
        </ThemedText>
      ) : null}
      <RowCard>
        {canBoost ? (
          <DatingRow
            icon="flash-outline"
            title={t("datingExtras.boost")}
            subtitle={boostSubtitle(boost)}
            trailing={
              boost.activeUntil || boost.remaining === 0 ? undefined : (
                <PillButton label={t("datingExtras.boostStart")} loading={starting} onPress={() => void start()} />
              )
            }
          />
        ) : null}
        {secondLook ? (
          <DatingRow
            icon="arrow-undo-outline"
            title={t("datingExtras.passes")}
            subtitle={t("datingExtras.passesRow")}
            onPress={() => router.push("/(app)/matchmaking/passes" as never)}
          />
        ) : null}
      </RowCard>
    </DatingGroup>
  );
}
