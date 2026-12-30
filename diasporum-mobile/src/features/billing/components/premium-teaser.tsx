/** Names one Premium benefit where it would be used, and leads to the plans. */
import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";

import { ThemedText } from "@/components/themed-text";
import { t } from "@/core/i18n";
import { useTheme } from "@/hooks/use-theme";
import { BorderRadius, Space } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";

export function PremiumTeaser({ title, body }: { title: string; body: string }) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={() => router.push("/(app)/billing/plans" as never)}
      accessibilityRole="button"
      accessibilityLabel={`${title}. ${body}`}
      accessibilityHint={t("premium.opensPlans")}
      style={({ pressed }) => [styles.card, { backgroundColor: theme.premiumSubtle }, pressed && styles.pressed]}
    >
      <Ionicons name="diamond-outline" size={20} color={theme.premium} />
      <View style={styles.copy}>
        <ThemedText style={TextStyles.name}>{title}</ThemedText>
        <ThemedText style={TextStyles.caption} themeColor="textSecondary">{body}</ThemedText>
      </View>
      <Ionicons name="chevron-forward" size={16} color={theme.premium} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: "row",
    alignItems: "center",
    gap: Space.md,
    borderRadius: BorderRadius.lg,
    paddingHorizontal: Space.lg,
    paddingVertical: Space.md,
  },
  copy: { flex: 1, gap: 2 },
  pressed: { opacity: 0.8 },
});
