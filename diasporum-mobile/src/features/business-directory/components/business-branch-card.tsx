/**
 * BusinessBranchCard — one branch row in the Branches tab: name, Primary
 * badge, address, distance/status, today's hours, phone, directions. Selecting
 * a card makes it the screen's selected branch (drives Overview address,
 * hours, directions and phone).
 */
import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import type { BusinessBranch } from "../types/directory-types";
import {
  branchStatus,
  formatAddress,
  formatClock,
  nowInZone,
} from "../utils/directory-format";
import { cardShadow } from "./directory-ui";

export function BusinessBranchCard({
  branch,
  selected,
  onSelect,
  onDirections,
  onCall,
}: {
  branch: BusinessBranch;
  selected: boolean;
  onSelect: () => void;
  onDirections: () => void;
  onCall: (phone: string) => void;
}) {
  const theme = useTheme();
  const address = formatAddress(branch.address);
  const status = branchStatus(branch);
  const todayDow = nowInZone(branch.timezone)?.dayOfWeek ?? null;
  const today = branch.hours.find((hour) => hour.dayOfWeek === todayDow);
  const todayHours = today && !today.closed && today.openTime && today.closeTime
    ? `${formatClock(today.openTime) ?? today.openTime.slice(0, 5)} – ${formatClock(today.closeTime) ?? today.closeTime.slice(0, 5)}`
    : "Closed today";

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${branch.locationName ?? "Branch"}${branch.primary ? ", primary" : ""}${selected ? ", selected" : ""}`}
      accessibilityState={{ selected }}
      onPress={onSelect}
      style={({ pressed }) => [
        styles.card,
        {
          backgroundColor: theme.elevated,
          borderColor: selected ? theme.primary : theme.border,
          borderWidth: selected ? 1.5 : 1,
        },
        cardShadow,
        pressed && styles.pressed,
      ]}
    >
      <View style={styles.titleRow}>
        <ThemedText style={styles.title} numberOfLines={1}>
          {branch.locationName ?? branch.address.city ?? "Main branch"}
        </ThemedText>
        {branch.primary ? (
          <View style={[styles.primaryBadge, { backgroundColor: theme.primarySurface }]}>
            <ThemedText style={[styles.primaryText, { color: theme.primary }]}>Primary</ThemedText>
          </View>
        ) : null}
        {selected ? (
          <Ionicons name="checkmark-circle" size={17} color={theme.primary} />
        ) : null}
      </View>

      {address ? (
        <View style={styles.row}>
          <Ionicons name="location-outline" size={15} color={theme.textSecondary} />
          <ThemedText type="small" themeColor="textSecondary" style={styles.flex}>
            {address}
          </ThemedText>
        </View>
      ) : null}

      <View style={styles.row}>
        {status ? (
          <>
            <View
              style={[
                styles.dot,
                { backgroundColor: status.open ? theme.success : theme.error },
              ]}
            />
            <ThemedText
              style={[
                styles.statusText,
                { color: status.open ? theme.success : theme.error },
              ]}
            >
              {status.open ? "Open now" : "Closed now"}
            </ThemedText>
          </>
        ) : null}
        <ThemedText type="small" themeColor="textSecondary">
          {status ? ` · ${todayHours}` : todayHours}
        </ThemedText>
      </View>

      <View style={styles.actions}>
        {branch.phone ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Call ${branch.phone}`}
            onPress={(event) => {
              event.stopPropagation();
              onCall(branch.phone as string);
            }}
            hitSlop={8}
            style={({ pressed }) => [styles.action, { borderColor: theme.border }, pressed && styles.pressed]}
          >
            <Ionicons name="call-outline" size={15} color={theme.primary} />
            <ThemedText style={[styles.actionText, { color: theme.primary }]}>{branch.phone}</ThemedText>
          </Pressable>
        ) : null}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Get directions to this branch"
          onPress={(event) => {
            event.stopPropagation();
            onDirections();
          }}
          hitSlop={8}
          style={({ pressed }) => [styles.action, { borderColor: theme.border }, pressed && styles.pressed]}
        >
          <Ionicons name="navigate-outline" size={15} color={theme.primary} />
          <ThemedText style={[styles.actionText, { color: theme.primary }]}>Directions</ThemedText>
        </Pressable>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: BorderRadius.lg, padding: Spacing.three, gap: 8 },
  pressed: { opacity: 0.85 },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  title: { flexShrink: 1, fontSize: 15, lineHeight: 20, fontWeight: "800" },
  primaryBadge: { borderRadius: BorderRadius.full, paddingHorizontal: 8, paddingVertical: 2 },
  primaryText: { fontSize: 10, lineHeight: 14, fontWeight: "800" },
  row: { flexDirection: "row", alignItems: "center", gap: 6 },
  flex: { flex: 1 },
  dot: { width: 7, height: 7, borderRadius: 4 },
  statusText: { fontSize: 12, lineHeight: 17, fontWeight: "700" },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 2 },
  action: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    borderWidth: 1,
    borderRadius: BorderRadius.full,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  actionText: { fontSize: 12, lineHeight: 16, fontWeight: "700" },
});
