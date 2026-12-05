/** Figma "Chart card": daily impressions as bars, the newest one highlighted. */
import React from "react";
import { StyleSheet, View } from "react-native";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import type { Bar } from "../utils/performance";

const PLOT = 110;

export function ImpressionsChart({ bars, grouped }: { bars: Bar[]; grouped: boolean }) {
  const theme = useTheme();
  const peak = Math.max(0, ...bars.map((b) => b.value));
  const total = bars.reduce((sum, b) => sum + b.value, 0);
  return (
    <View
      style={[styles.card, { borderColor: theme.borderDefault }]}
      accessible
      accessibilityLabel={`Impressions chart, ${total.toLocaleString()} in this period`}
    >
      <View style={styles.head}>
        <ThemedText style={TextStyles.name}>{grouped ? "Impressions" : "Daily impressions"}</ThemedText>
        <ThemedText style={TextStyles.caption} themeColor="textSecondary">Verified only</ThemedText>
      </View>
      {peak === 0 ? (
        <ThemedText style={[TextStyles.caption, styles.empty]} themeColor="textSecondary">
          Nothing delivered in this period.
        </ThemedText>
      ) : (
        <>
          <View style={styles.plot}>
            {bars.map((bar, index) => (
              <View key={bar.from} style={styles.column}>
                <View
                  style={[
                    styles.bar,
                    {
                      height: bar.value === 0 ? 0 : Math.max(4, Math.round((bar.value / peak) * PLOT)),
                      backgroundColor: index === bars.length - 1 ? theme.brand : theme.brandSubtle,
                    },
                  ]}
                />
              </View>
            ))}
          </View>
          <View style={styles.labels}>
            {bars.some((b, i) => b.label && i !== 0 && i !== bars.length - 1) ? (
              bars.map((bar) => (
                <ThemedText key={bar.from} style={[TextStyles.tabLabel, styles.column, styles.centred]} themeColor="textSecondary">
                  {bar.label}
                </ThemedText>
              ))
            ) : (
              <>
                <ThemedText style={TextStyles.tabLabel} themeColor="textSecondary">{bars[0]?.label}</ThemedText>
                <ThemedText style={TextStyles.tabLabel} themeColor="textSecondary">{bars[bars.length - 1]?.label}</ThemedText>
              </>
            )}
          </View>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: 12, borderWidth: 1, borderRadius: BorderRadius.lg, paddingHorizontal: Spacing.three, paddingVertical: 12 },
  head: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  empty: { paddingVertical: Spacing.four, textAlign: "center" },
  plot: { flexDirection: "row", alignItems: "flex-end", gap: 4, height: PLOT },
  column: { flex: 1, alignItems: "center" },
  bar: { width: "100%", maxWidth: 28, borderTopLeftRadius: 6, borderTopRightRadius: 6 },
  labels: { flexDirection: "row", justifyContent: "space-between", gap: 4 },
  centred: { textAlign: "center" },
});
