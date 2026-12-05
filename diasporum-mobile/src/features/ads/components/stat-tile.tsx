/** Figma "Stat Tile": label, large value and an optional comparison line. */
import React from "react";
import { StyleSheet, View } from "react-native";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";

export function StatTile({
  label,
  value,
  note,
  good = false,
}: {
  label: string;
  value: string;
  note?: string | null;
  /** Colours the note as an improvement. */
  good?: boolean;
}) {
  const theme = useTheme();
  return (
    <View style={[styles.tile, { backgroundColor: theme.surface }]} accessible accessibilityLabel={[label, value, note].filter(Boolean).join(", ")}>
      <ThemedText style={TextStyles.caption} themeColor="textSecondary" numberOfLines={1}>{label}</ThemedText>
      <ThemedText style={TextStyles.title} numberOfLines={1} adjustsFontSizeToFit>{value}</ThemedText>
      {note ? (
        <ThemedText style={[TextStyles.tabLabel, { color: good ? theme.success : theme.textSecondary }]} numberOfLines={2}>
          {note}
        </ThemedText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  tile: {
    flexBasis: "46%",
    flexGrow: 1,
    gap: 2,
    borderRadius: BorderRadius.md,
    paddingHorizontal: Spacing.three,
    paddingVertical: 12,
  },
});
