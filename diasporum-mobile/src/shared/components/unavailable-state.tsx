/**
 * Friendly full-screen state for a feature that is switched off in the
 * community being viewed. Replaces the generic "Something went wrong" dead end.
 */
import React from "react";
import { StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { useTheme } from "@/hooks/use-theme";
import { Spacing } from "@/shared/theme/spacing";
import { PrimaryButton } from "./primary-button";

export function UnavailableState({
  feature,
  onPrimary,
  primaryLabel,
  onSecondary,
  secondaryLabel,
}: {
  feature?: string;
  onPrimary: () => void;
  primaryLabel: string;
  onSecondary?: () => void;
  secondaryLabel?: string;
}) {
  const theme = useTheme();
  return (
    <ThemedView style={styles.container} accessibilityLiveRegion="polite">
      <Ionicons name="lock-closed-outline" size={40} color={theme.textSecondary} />
      <ThemedText type="subtitle" style={styles.center}>
        {feature ? `${feature} isn't available here` : "Not available here"}
      </ThemedText>
      <ThemedText type="small" themeColor="textSecondary" style={styles.message}>
        This feature isn&apos;t turned on for the community you&apos;re viewing. Switch
        communities or head back to something that is.
      </ThemedText>
      <View style={styles.actions}>
        <PrimaryButton label={primaryLabel} onPress={onPrimary} />
        {onSecondary && secondaryLabel ? (
          <PrimaryButton label={secondaryLabel} onPress={onSecondary} variant="secondary" />
        ) : null}
      </View>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: Spacing.four,
    gap: Spacing.three,
  },
  center: { textAlign: "center" },
  message: { textAlign: "center", maxWidth: 300 },
  actions: { gap: Spacing.two, alignSelf: "stretch", maxWidth: 300 },
});
