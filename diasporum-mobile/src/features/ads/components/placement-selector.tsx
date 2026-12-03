/**
 * PlacementSelector — card-based multi-select for the active placement
 * catalogue returned by the backend.
 */

import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import type { PlacementView } from "../types/advertiser-types";
import { placementIcon } from "../utils/ad-labels";
import { FORMAT_LABELS } from "../utils/creative-form";

function formatRequirement(format: string): string {
  const label = FORMAT_LABELS[format] ?? format.toLowerCase().replace(/_/g, " ");
  return `Requires a ${label} creative`;
}

export function PlacementSelector({
  placements,
  selected,
  onToggle,
  error,
}: {
  placements: PlacementView[];
  selected: string[];
  onToggle: (code: string) => void;
  error?: string;
}) {
  const theme = useTheme();
  return (
    <View style={styles.root}>
      {placements.map((placement) => {
        const on = selected.includes(placement.code);
        return (
          <Pressable
            key={placement.code}
            onPress={() => onToggle(placement.code)}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            accessibilityLabel={`${placement.name}, ${placement.surface}`}
            style={({ pressed }) => [
              styles.card,
              {
                borderColor: error && !on ? theme.error : on ? theme.primary : theme.border,
                backgroundColor: on ? theme.primarySurface : theme.background,
              },
              pressed && styles.pressed,
            ]}
          >
            <View
              style={[
                styles.iconWrap,
                { backgroundColor: on ? theme.primary : theme.backgroundElement },
              ]}
            >
              <Ionicons
                name={placementIcon(placement.code)}
                size={20}
                color={on ? theme.onPrimary : theme.primary}
              />
            </View>
            <View style={styles.copy}>
              <ThemedText style={styles.name}>{placement.name}</ThemedText>
              <ThemedText style={styles.meta} themeColor="textSecondary">
                {placement.surface.toLowerCase().replace(/_/g, " ")} · {formatRequirement(placement.format)}
              </ThemedText>
            </View>
            <Ionicons
              name={on ? "checkbox" : "square-outline"}
              size={22}
              color={on ? theme.primary : theme.textMuted}
            />
          </Pressable>
        );
      })}
      {error ? (
        <ThemedText style={[styles.error, { color: theme.error }]} accessibilityRole="alert">
          {error}
        </ThemedText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: Spacing.two },
  card: {
    minHeight: 68,
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.three - 4,
    borderWidth: 1.5,
    borderRadius: BorderRadius.lg,
    paddingHorizontal: Spacing.three - 4,
    paddingVertical: Spacing.two + 2,
  },
  iconWrap: {
    width: 42,
    height: 42,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  copy: { flex: 1, gap: 2 },
  name: { fontSize: 15, lineHeight: 20, fontWeight: "700" },
  meta: { fontSize: 12, lineHeight: 16, textTransform: "capitalize" },
  error: { fontSize: 13, lineHeight: 18 },
  pressed: { opacity: 0.8 },
});
