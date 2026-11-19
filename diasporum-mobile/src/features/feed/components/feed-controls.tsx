/**
 * FeedControls — CategoryFilter (quiet outlined chips, backend-driven) and
 * ModeToggle (For You / Latest pill). Both restrained so the timeline leads.
 */
import React from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { BrandColors } from "@/shared/theme/colors";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import type { CategoryView, FeedMode } from "../types/feed-types";

export function CategoryFilter({
  categories,
  selected,
  onSelect,
}: {
  categories: CategoryView[];
  selected: string | null;
  onSelect: (id: string | null) => void;
}) {
  const theme = useTheme();
  if (categories.length === 0) return null;

  const chip = (active: boolean) => [
    styles.chip,
    active
      ? {
          backgroundColor: BrandColors.primary,
          borderColor: BrandColors.primary,
        }
      : { backgroundColor: theme.background, borderColor: theme.border },
  ];
  const chipText = (active: boolean) => [
    styles.chipText,
    { color: active ? BrandColors.white : theme.textSecondary },
  ];

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.strip}
    >
      <Pressable
        onPress={() => onSelect(null)}
        style={({ pressed }) => [
          chip(selected === null),
          pressed && styles.pressed,
        ]}
        accessibilityRole="button"
        accessibilityState={{ selected: selected === null }}
        accessibilityLabel="All posts"
      >
        <ThemedText style={chipText(selected === null)}>All</ThemedText>
      </Pressable>
      {categories.map((c) => {
        const active = c.id === selected;
        return (
          <Pressable
            key={c.id}
            onPress={() => onSelect(active ? null : c.id)}
            style={({ pressed }) => [chip(active), pressed && styles.pressed]}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            accessibilityLabel={c.name}
          >
            <ThemedText style={chipText(active)}>{c.name}</ThemedText>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const MODES: { key: FeedMode; label: string }[] = [
  { key: "FOR_YOU", label: "For you" },
  { key: "FOLLOWING", label: "Following" },
  { key: "LATEST", label: "Latest" },
];

/** Timeline mode tabs: For you (ranked) / Following / Latest. */
export function FeedModeTabs({
  mode,
  onChange,
}: {
  mode: FeedMode;
  onChange: (m: FeedMode) => void;
}) {
  const theme = useTheme();
  return (
    <View
      style={[styles.modes, { borderBottomColor: theme.border }]}
      accessibilityRole="tablist"
    >
      {MODES.map((m) => {
        const active = m.key === mode;
        return (
          <Pressable
            key={m.key}
            onPress={() => onChange(m.key)}
            style={({ pressed }) => [styles.modeTab, pressed && styles.pressed]}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            accessibilityLabel={`${m.label} feed`}
          >
            <ThemedText
              style={[
                styles.modeText,
                { color: active ? theme.text : theme.textSecondary },
                active && styles.modeTextActive,
              ]}
            >
              {m.label}
            </ThemedText>
            <View
              style={[
                styles.modeUnderline,
                { backgroundColor: active ? theme.text : "transparent" },
              ]}
            />
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  strip: {
    flexDirection: "row",
    gap: Spacing.two,
    paddingHorizontal: Spacing.two,
    paddingTop: Spacing.three,
    paddingBottom: Spacing.one,
  },
  chip: {
    minHeight: 34,
    justifyContent: "center",
    paddingHorizontal: Spacing.three,
    paddingVertical: 6,
    borderRadius: BorderRadius.full,
    borderWidth: 1,
  },
  chipText: { fontSize: 12, fontWeight: "600", lineHeight: 17 },
  modes: {
    flexDirection: "row",
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: Spacing.two,
  },
  modeTab: { flex: 1, alignItems: "center", paddingTop: 10 },
  modeText: { fontSize: 14, fontWeight: "600", lineHeight: 20 },
  modeTextActive: { fontWeight: "800" },
  modeUnderline: { height: 2, width: 36, borderRadius: 1, marginTop: 8 },
  pressed: { opacity: 0.7 },
});
