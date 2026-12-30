/** One limit of a business plan: how much is used, with a bar when there is a cap. */
import React from "react";
import { StyleSheet, View } from "react-native";

import { ThemedText } from "@/components/themed-text";
import { t, type TranslationKey } from "@/core/i18n";
import { useTheme } from "@/hooks/use-theme";
import { Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import type { BusinessLimit } from "../types/business-types";

const NAMES: Record<string, TranslationKey> = {
  BUSINESS_TEAM_SEATS: "businessPlan.seats",
  BUSINESS_PROFILE_CREATE: "businessPlan.profiles",
  BUSINESS_LOCATION_CREATE: "businessPlan.locations",
  AD_CAMPAIGN_CREATE: "businessPlan.campaigns",
  BUSINESS_AD_CREDIT: "businessPlan.adCredit",
};

export function PlanLimitRow({ limit }: { limit: BusinessLimit }) {
  const theme = useTheme();
  const name = NAMES[limit.featureKey];
  if (!name) return null;
  const used = limit.used.toLocaleString();
  const amount =
    limit.limit == null
      ? t("businessPlan.unlimited", { used })
      : limit.limit === 0
        ? t("businessPlan.notIncluded")
        : t("businessPlan.used", { used, limit: limit.limit.toLocaleString() });
  const share = limit.limit ? Math.min(1, limit.used / limit.limit) : null;
  return (
    <View style={styles.row} accessible accessibilityLabel={`${t(name)}: ${amount}`}>
      <View style={styles.text}>
        <ThemedText style={[TextStyles.name, styles.name]} numberOfLines={2}>{t(name)}</ThemedText>
        <ThemedText style={TextStyles.labelSmall} themeColor="textSecondary">{amount}</ThemedText>
      </View>
      {share != null ? (
        <View style={[styles.track, { backgroundColor: theme.borderSubtle }]}>
          <View
            style={[
              styles.fill,
              { width: `${share * 100}%`, backgroundColor: share >= 1 ? theme.warning : theme.brand },
            ]}
          />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { gap: 6, paddingVertical: Spacing.one },
  text: { flexDirection: "row", alignItems: "baseline", gap: Spacing.two },
  name: { flex: 1, minWidth: 0 },
  track: { height: 6, borderRadius: 3, overflow: "hidden" },
  fill: { height: 6, borderRadius: 3 },
});
