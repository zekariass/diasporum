/**
 * WizardProgress — numbered step header and progress indicator for the
 * campaign creation flow.
 */

import React from "react";
import { StyleSheet, View } from "react-native";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";

export function WizardProgress({
  step,
  total,
  title,
  subtitle,
}: {
  step: number;
  total: number;
  title: string;
  subtitle: string;
}) {
  const theme = useTheme();
  const progress = Math.max(0, Math.min(1, step / total));
  return (
    <View style={styles.root}>
      <View style={styles.topRow}>
        <View style={[styles.stepBadge, { backgroundColor: theme.primary }]}>
          <ThemedText style={[styles.stepNumber, { color: theme.onPrimary }]}>{step}</ThemedText>
        </View>
        <View style={styles.copy}>
          <ThemedText style={styles.title} accessibilityRole="header">
            {title}
          </ThemedText>
          <ThemedText style={styles.subtitle} themeColor="textSecondary">
            {subtitle}
          </ThemedText>
        </View>
        <ThemedText style={styles.count} themeColor="textSecondary">
          {step}/{total}
        </ThemedText>
      </View>
      <View style={[styles.track, { backgroundColor: theme.backgroundElement }]}
        accessibilityRole="progressbar"
        accessibilityValue={{ min: 0, max: total, now: step }}
      >
        <View
          style={[styles.fill, { backgroundColor: theme.primary, width: `${progress * 100}%` }]}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: Spacing.three - 4 },
  topRow: { flexDirection: "row", alignItems: "center", gap: Spacing.three - 4 },
  stepBadge: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
  },
  stepNumber: { fontSize: 15, lineHeight: 20, fontWeight: "800" },
  copy: { flex: 1, gap: 1 },
  title: { fontSize: 17, lineHeight: 22, fontWeight: "800" },
  subtitle: { fontSize: 13, lineHeight: 18 },
  count: { fontSize: 12, lineHeight: 16, fontVariant: ["tabular-nums"] },
  track: { height: 5, borderRadius: BorderRadius.full, overflow: "hidden" },
  fill: { height: 5, borderRadius: BorderRadius.full },
});
