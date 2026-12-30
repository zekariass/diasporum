/** What Premium adds to dating, in dating settings: a profile boost and a second look at passes. */
import React, { useCallback, useState } from "react";
import { StyleSheet, View } from "react-native";
import { router, useFocusEffect } from "expo-router";

import { ThemedText } from "@/components/themed-text";
import { t } from "@/core/i18n";
import { PremiumTeaser } from "@/features/billing/components/premium-teaser";
import { useMemberBenefits } from "@/features/billing/hooks/use-member-benefits";
import { findBenefit } from "@/features/billing/utils/plan-benefits";
import { useTheme } from "@/hooks/use-theme";
import { PrimaryButton } from "@/shared/components/primary-button";
import { GroupLabel, SettingsRow } from "@/shared/components/settings-row";
import { Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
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
  const theme = useTheme();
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
    <View style={styles.root}>
      <GroupLabel>{t("datingExtras.group")}</GroupLabel>
      {canBoost ? (
        <SettingsRow
          icon="flash-outline"
          title={t("datingExtras.boost")}
          subtitle={boostSubtitle(boost)}
          trailing={
            boost.activeUntil || boost.remaining === 0 ? undefined : (
              <PrimaryButton
                label={t("datingExtras.boostStart")}
                variant="secondary"
                loading={starting}
                onPress={() => void start()}
              />
            )
          }
        />
      ) : null}
      {error ? (
        <ThemedText accessibilityRole="alert" style={[TextStyles.caption, styles.error, { color: theme.danger }]}>
          {error}
        </ThemedText>
      ) : null}
      {secondLook ? (
        <SettingsRow
          icon="arrow-undo-outline"
          title={t("datingExtras.passes")}
          subtitle={t("datingExtras.passesRow")}
          onPress={() => router.push("/(app)/matchmaking/passes" as never)}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  // The rows carry their own gutter; pull them out of the screen's padding.
  root: { marginHorizontal: -Spacing.three },
  error: { paddingHorizontal: Spacing.three },
});
