/**
 * BusinessHours — open/closed status line that expands into the full
 * seven-day schedule for a branch. Status uses the shared branch evaluator
 * (branch timezone, closed days, overnight intervals); the schedule
 * highlights the current day.
 */
import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import type { BusinessBranch } from "../types/directory-types";
import { InfoRow } from "./business-info-row";
import {
  branchStatus,
  formatClock,
  formatHour,
  nowInZone,
  weekdayName,
} from "../utils/directory-format";

/** Colored dot + "Open now · Closes 10:00 PM" text used in the identity block. */
export function OpenStatusLine({
  branch,
  expanded,
  onToggle,
}: {
  branch: BusinessBranch;
  expanded: boolean;
  onToggle: () => void;
}) {
  const theme = useTheme();
  const status = branchStatus(branch);
  if (!status) return null;
  const color = status.open ? theme.success : theme.error;
  const label = status.open
    ? `Open now${status.time ? ` · Closes ${formatClock(status.time) ?? status.time}` : ""}`
    : `Closed now${status.time ? ` · Opens ${status.dayPrefix}${formatClock(status.time) ?? status.time}` : ""}`;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label}. Show opening hours`}
      accessibilityState={{ expanded }}
      onPress={onToggle}
      style={({ pressed }) => [styles.statusRow, pressed && styles.pressed]}
    >
      <View style={[styles.dot, { backgroundColor: color }]} />
      <ThemedText style={[styles.statusText, { color }]} numberOfLines={1}>
        {label}
      </ThemedText>
      <Ionicons
        name={expanded ? "chevron-up" : "chevron-down"}
        size={15}
        color={theme.textSecondary}
      />
    </Pressable>
  );
}

/** "Opening hours" row of the info card + expandable weekly table. */
export function HoursRow({
  branch,
  expanded,
  onToggle,
}: {
  branch: BusinessBranch;
  expanded: boolean;
  onToggle: () => void;
}) {
  const theme = useTheme();
  const status = branchStatus(branch);
  const statusText = !status
    ? "No published hours"
    : status.open
      ? `Open now · Closes ${formatClock(status.time) ?? status.time ?? ""}`
      : `Closed now${status.time ? ` · Opens ${status.dayPrefix}${formatClock(status.time) ?? status.time}` : ""}`;
  return (
    <View>
      <InfoRow
        icon="time-outline"
        label="Opening hours"
        detail={statusText}
        detailColor={!status ? undefined : status.open ? theme.success : theme.danger}
        accessibilityLabel={`Opening hours, ${statusText}`}
        expanded={expanded}
        trailing={expanded ? "chevron-up" : "chevron-down"}
        onPress={onToggle}
      />
      {expanded ? (
        <View style={styles.weeklyInset}>
          <WeeklyHours branch={branch} />
        </View>
      ) : null}
    </View>
  );
}

/** Full Mon–Sun schedule; the branch-local current day is highlighted. */
export function WeeklyHours({ branch }: { branch: BusinessBranch }) {
  const theme = useTheme();
  const today = nowInZone(branch.timezone)?.dayOfWeek ?? null;
  return (
    <View style={[styles.weekly, { backgroundColor: theme.backgroundElement, borderColor: theme.border }]}>
      {[1, 2, 3, 4, 5, 6, 7].map((day) => {
        const row = branch.hours.find((hour) => hour.dayOfWeek === day);
        const isToday = day === today;
        const text = row ? formatHour(row) : "Closed";
        const timed = row && !row.closed && row.openTime && row.closeTime;
        const display = timed
          ? `${formatClock(row.openTime) ?? row.openTime?.slice(0, 5)} – ${formatClock(row.closeTime) ?? row.closeTime?.slice(0, 5)}`
          : text;
        return (
          <View key={day} style={styles.weekRow}>
            <ThemedText
              style={[
                styles.weekDay,
                isToday && { color: theme.brand, fontWeight: "800" },
              ]}
              themeColor={isToday ? undefined : "textSecondary"}
            >
              {weekdayName(day)}
              {isToday ? "  ·  today" : ""}
            </ThemedText>
            <ThemedText
              style={[styles.weekHours, isToday && { color: theme.brand, fontWeight: "800" }]}
              themeColor={isToday || text !== "Closed" ? undefined : "textMuted"}
            >
              {display}
            </ThemedText>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  statusRow: { flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "flex-start" },
  dot: { width: 8, height: 8, borderRadius: 4 },
  statusText: { fontSize: 13, lineHeight: 18, fontWeight: "700" },
  pressed: { opacity: 0.7 },
  weeklyInset: { paddingHorizontal: Spacing.three, paddingBottom: Spacing.three },
  weekly: {
    marginTop: Spacing.one,
    borderRadius: BorderRadius.md,
    borderWidth: 1,
    padding: Spacing.three,
    gap: 7,
  },
  weekRow: { flexDirection: "row", justifyContent: "space-between", gap: Spacing.three },
  weekDay: { fontSize: 13, lineHeight: 18, fontWeight: "600" },
  weekHours: { fontSize: 13, lineHeight: 18 },
});
