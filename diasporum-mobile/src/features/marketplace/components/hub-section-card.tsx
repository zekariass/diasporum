/**
 * HubSectionCard — one marketplace feature on the Market hub: a tappable
 * card with an accent-tinted squircle icon, name, "See all", and a stat row
 * showing the number of active listings ("24 products", "50+ providers").
 * Loading shows a thin spinner row; a failed count hides the stat row —
 * the section itself always stays navigable.
 */

import React from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { Spacing } from "@/shared/theme/spacing";
import type { HubAccentKey, HubSection } from "../hooks/use-market-hub";

type Accent = { fg: string; bg: string };

/** Accents with no theme token — tailwind-palette pairs, picked per scheme. */
const CUSTOM_ACCENTS: Partial<Record<HubAccentKey, { light: Accent; dark: Accent }>> = {
  events: {
    light: { fg: "#0F766E", bg: "#CCFBF1" },
    dark: { fg: "#5EEAD4", bg: "#134E4A" },
  },
  businesses: {
    light: { fg: "#4F46E5", bg: "#E0E7FF" },
    dark: { fg: "#A5B4FC", bg: "#312E81" },
  },
};

function useAccent(key: HubAccentKey): Accent {
  const theme = useTheme();
  const scheme = useColorScheme();
  const custom = CUSTOM_ACCENTS[key];
  if (custom) return scheme === "dark" ? custom.dark : custom.light;
  return { fg: theme.primary, bg: theme.primarySurface };
}

export function HubSectionCard({ section }: { section: HubSection }) {
  const theme = useTheme();
  const router = useRouter();
  const scheme = useColorScheme();
  const accent = useAccent(section.accent);
  const { count } = section;

  return (
    <Pressable
      onPress={() => router.push(section.route as never)}
      style={({ pressed }) => [
        styles.card,
        {
          backgroundColor: theme.backgroundElement,
          borderColor: theme.border,
          shadowColor: theme.text,
        },
        pressed && styles.pressed,
      ]}
      accessibilityRole="button"
      accessibilityLabel={`${section.title}, see all`}
      testID={`hub-${section.key}`}
    >
      <View style={styles.header}>
        <View style={[styles.headerIcon, { backgroundColor: accent.fg }]}>
          <Ionicons
            name={section.icon}
            size={21}
            color={scheme === "dark" ? "#000000" : "#FFFFFF"}
          />
        </View>
        <View style={styles.headerCopy}>
          <ThemedText style={styles.headerTitle}>{section.title}</ThemedText>
          <ThemedText
            style={styles.headerSubtitle}
            themeColor="textSecondary"
            numberOfLines={1}
          >
            {section.subtitle}
          </ThemedText>
        </View>
        <ThemedText style={[styles.seeAll, { color: accent.fg }]}>
          See all
        </ThemedText>
        <Ionicons name="chevron-forward" size={18} color={accent.fg} />
      </View>

      {count === null ? null : (
        <View style={[styles.statRow, { borderTopColor: theme.border }]}>
          {count === undefined ? (
            <ActivityIndicator size="small" color={theme.textSecondary} />
          ) : count.value === 0 ? (
            <ThemedText style={styles.emptyText} themeColor="textSecondary">
              No {section.countNoun} yet — be the first.
            </ThemedText>
          ) : (
            <ThemedText style={styles.statText}>
              <ThemedText style={[styles.countNum, { color: accent.fg }]}>
                {count.value}
                {count.estimated ? "+" : ""}
              </ThemedText>{" "}
              <ThemedText style={styles.statLabel} themeColor="textSecondary">
                {section.countNoun}
              </ThemedText>
            </ThemedText>
          )}
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    marginHorizontal: Spacing.two,
    marginVertical: 6,
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: Spacing.two,
    paddingTop: Spacing.three,
    paddingBottom: Spacing.two,
    shadowOpacity: 0.06,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
  },
  headerIcon: {
    width: 40,
    height: 40,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  headerCopy: { flex: 1, minWidth: 0, gap: 2 },
  headerTitle: { fontSize: 17, fontWeight: "700", lineHeight: 21 },
  headerSubtitle: { fontSize: 13, lineHeight: 16 },
  seeAll: { fontSize: 13, fontWeight: "600" },
  statRow: {
    borderTopWidth: StyleSheet.hairlineWidth,
    marginTop: Spacing.two,
    paddingTop: Spacing.two,
    minHeight: 24,
    justifyContent: "center",
  },
  statText: { fontSize: 13, lineHeight: 17 },
  countNum: { fontSize: 15, fontWeight: "800" },
  statLabel: { fontSize: 13, lineHeight: 17 },
  emptyText: { fontSize: 13, fontStyle: "italic" },
  pressed: { opacity: 0.65 },
});
