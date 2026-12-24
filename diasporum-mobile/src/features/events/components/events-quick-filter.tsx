/**
 * EventsQuickFilter — the segmented "when / free" control under the Events
 * header (concept "04 · Events"). The date windows are mutually exclusive and
 * tapping the active one again goes back to "any day"; Free is an independent
 * toggle. Every segment reports its own selected state to screen readers.
 */
import React from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { BorderRadius, Elevation, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import { haptic } from "@/shared/utils/haptics";
import type { DateFilter } from "./event-filter-drawer";
import { DATE_LABEL, QUICK_DATES } from "../utils/event-discovery";

type QuickDate = (typeof QUICK_DATES)[number];

/** Short visible labels; the full DATE_LABEL is what screen readers hear. */
const SHORT_LABEL: Record<QuickDate, string> = {
  TODAY: "Today",
  WEEKEND: "Weekend",
  NEXT7: "7 days",
};

export function EventsQuickFilter({
  date,
  freeOnly,
  onDate,
  onToggleFree,
}: {
  date: DateFilter;
  freeOnly: boolean;
  onDate: (date: DateFilter) => void;
  onToggleFree: () => void;
}) {
  const theme = useTheme();
  const segment = (key: string, label: string, a11yLabel: string, selected: boolean, onPress: () => void) => (
    <Pressable
      key={key}
      onPress={() => {
        haptic.selection();
        onPress();
      }}
      accessibilityRole="button"
      accessibilityLabel={a11yLabel}
      accessibilityState={{ selected }}
      style={[styles.segment, selected && [styles.segmentOn, { backgroundColor: theme.surfaceRaised }]]}
    >
      <ThemedText
        style={TextStyles.labelSmall}
        themeColor={selected ? "textPrimary" : "textSecondary"}
        numberOfLines={1}
      >
        {label}
      </ThemedText>
    </Pressable>
  );
  return (
    <View style={[styles.track, { backgroundColor: theme.selected }]} accessibilityLabel="Quick filters">
      {QUICK_DATES.map((d) =>
        segment(d, SHORT_LABEL[d], DATE_LABEL[d], date === d, () => onDate(date === d ? "ANY" : d)),
      )}
      {segment("free", "Free", "Free", freeOnly, onToggleFree)}
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    flexDirection: "row",
    marginHorizontal: Spacing.three,
    padding: 4,
    borderRadius: BorderRadius.full,
  },
  segment: {
    flex: 1,
    minHeight: 40,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: Spacing.one,
    borderRadius: BorderRadius.full,
  },
  segmentOn: Elevation[1],
});
