/** Profile entry point to the member's subscription / billing screens (Figma premium card). */

import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { t } from "@/core/i18n";
import { useTheme } from "@/hooks/use-theme";
import { BorderRadius, Space } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import type { SubscriptionSummary } from "../utils/subscription-summary";

export function SubscriptionEntryCard({
  summary,
  onPress,
}: {
  /** Null until the server has answered; the card then only names the destination. */
  summary: SubscriptionSummary | null;
  onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={t("premium.openSubscription")}
      style={({ pressed }) => [
        styles.card,
        { backgroundColor: theme.premiumSubtle },
        pressed && styles.pressed,
      ]}
    >
      <View style={[styles.tile, { backgroundColor: theme.surfaceRaised }]}>
        <Ionicons name="diamond-outline" size={20} color={theme.premium} />
      </View>
      <View style={styles.copy}>
        <ThemedText style={TextStyles.name}>{summary?.title ?? t("premium.subscription")}</ThemedText>
        <ThemedText style={TextStyles.caption} themeColor="textSecondary">
          {summary?.subtitle ?? t("premium.entrySubtitle")}
        </ThemedText>
      </View>
      <ThemedText style={[TextStyles.labelSmall, { color: theme.premium }]}>{summary?.action ?? t("premium.manage")}</ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: "row",
    alignItems: "center",
    gap: Space.md,
    marginHorizontal: Space.lg,
    borderRadius: BorderRadius.lg,
    paddingHorizontal: Space.lg,
    paddingVertical: Space.md,
  },
  tile: {
    width: 40,
    height: 40,
    borderRadius: BorderRadius.md,
    alignItems: "center",
    justifyContent: "center",
  },
  copy: { flex: 1, gap: 2 },
  pressed: { opacity: 0.8 },
});
