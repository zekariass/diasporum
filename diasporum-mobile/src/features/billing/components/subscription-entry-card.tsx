/** Profile entry point to the member's subscription / billing screens (Figma premium card). */

import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { BorderRadius, Space } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";

export function SubscriptionEntryCard({ onPress }: { onPress: () => void }) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel="Open subscription"
      style={({ pressed }) => [
        styles.card,
        { backgroundColor: theme.premiumSubtle },
        pressed && styles.pressed,
      ]}
    >
      <View style={[styles.tile, { backgroundColor: theme.surface }]}>
        <Ionicons name="diamond-outline" size={20} color={theme.premium} />
      </View>
      <View style={styles.copy}>
        <ThemedText style={TextStyles.name}>Subscription</ThemedText>
        <ThemedText style={TextStyles.caption} themeColor="textSecondary">
          View your plan, pay or renew
        </ThemedText>
      </View>
      <ThemedText style={[TextStyles.labelSmall, { color: theme.premium }]}>Manage</ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: "row",
    alignItems: "center",
    gap: Space.md,
    marginHorizontal: Space.lg,
    marginTop: Space.lg,
    borderRadius: BorderRadius.lg,
    padding: Space.lg,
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
