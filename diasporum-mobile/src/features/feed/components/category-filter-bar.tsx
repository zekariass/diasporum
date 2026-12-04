/**
 * CategoryFilterBar — v10.17 horizontal category strip replacing the inline
 * Feed/Help/Polls tabs of the retired FeatureNav. Renders an "All" chip plus one chip per
 * backend-driven FEED category (iconKey + colorToken), then a trailing group
 * of fixed route chips (Clips, Events, Businesses).
 *
 * Stateless: caller owns the selected category id.
 */

import React from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import type { ComponentProps } from "react";

import { ThemedText } from "@/components/themed-text";
import type { ThemeColor, ThemeTokens } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";

import { Spacing } from "@/shared/theme/spacing";
import { useSession } from "@/core/session/session-provider";
import {
  FEATURE_MODULE_KEYS,
  isCommunityModuleEnabled,
} from "@/core/session/community-capabilities";
import type { CategoryView } from "../types/feed-types";

type IconName = ComponentProps<typeof Ionicons>["name"];

/** Named colorToken values seeded by V62 — fallback keeps chips readable. */
const TOKEN_COLORS: Record<string, ThemeColor> = {
  slate: "categoryGeneral",
  blue: "categoryQuestions",
  teal: "categoryJobs",
  amber: "categoryProperty",
  indigo: "categoryVehicles",
  violet: "categoryPolls",
  cyan: "categoryServices",
  orange: "categorySpareBag",
  green: "categoryShop",
};

function tokenColor(token: string | null, theme: ThemeTokens): string {
  return theme[(token && TOKEN_COLORS[token]) || "brand"];
}

interface RouteChip {
  key: string;
  icon: IconName;
  label: string;
  route: string;
}

/** Fixed destination chips — independent of the taxonomy. */
export const CATEGORY_BAR_ROUTES: RouteChip[] = [
  { key: "reels", icon: "film-outline", label: "Clips", route: "/(app)/reels" },
  { key: "event", icon: "calendar-outline", label: "Events", route: "/(app)/events" },
  { key: "business", icon: "storefront-outline", label: "Businesses", route: "/(app)/businesses" },
];

export function CategoryFilterBar({
  categories,
  loading,
  selectedCategoryId,
  onSelect,
  onSelectRoute,
}: {
  categories: CategoryView[];
  loading: boolean;
  selectedCategoryId: string | null;
  onSelect: (categoryId: string | null) => void;
  onSelectRoute: (route: string) => void;
}) {
  
  const theme = useTheme();
  const { session } = useSession();
  const routes = CATEGORY_BAR_ROUTES.filter((chip) => {
    const moduleKey = FEATURE_MODULE_KEYS[chip.key];
    return (
      moduleKey == null || isCommunityModuleEnabled(session?.access, moduleKey)
    );
  });

  const renderChip = (
    key: string,
    label: string,
    icon: IconName,
    color: string,
    active: boolean,
    onPress: () => void,
  ) => (
    <Pressable
      key={key}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: active }}
      style={({ pressed }) => [
        styles.chip,
        {
          backgroundColor: active ? color + "1A" : theme.backgroundElement,
          borderColor: active ? color : theme.border,
        },
        pressed && styles.pressed,
      ]}
    >
      <Ionicons name={icon} size={15} color={active ? color : theme.textSecondary} />
      <ThemedText
        style={[styles.chipLabel, { color: active ? color : theme.textSecondary }]}
        numberOfLines={1}
      >
        {label}
      </ThemedText>
    </Pressable>
  );

  return (
    <View style={[styles.wrap, { borderBottomColor: theme.border }]}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.strip}
      >
        {renderChip("all", "All", "apps-outline",
          selectedCategoryId == null ? theme.brand : theme.textSecondary,
          selectedCategoryId == null, () => onSelect(null))}

        {loading
          ? [0, 1, 2].map((i) => (
              <View
                key={`skel-${i}`}
                style={[styles.skeleton, { backgroundColor: theme.backgroundElement }]}
              >
                <ActivityIndicator size={12} color={theme.textSecondary} />
              </View>
            ))
          : categories.map((c) =>
              renderChip(
                c.id,
                c.name,
                ((c.iconKey ?? "pricetag-outline") as IconName),
                tokenColor(c.colorToken, theme),
                selectedCategoryId === c.id,
                () => onSelect(selectedCategoryId === c.id ? null : c.id),
              ),
            )}

        {routes.length > 0 ? (
          <View style={[styles.divider, { backgroundColor: theme.border }]} />
        ) : null}

        {routes.map((chip) => (
          <Pressable
            key={chip.key}
            onPress={() => onSelectRoute(chip.route)}
            accessibilityRole="button"
            accessibilityLabel={chip.label}
            accessibilityHint={`Opens the ${chip.label} screen`}
            style={({ pressed }) => [
              styles.chip,
              { backgroundColor: theme.backgroundElement, borderColor: theme.border },
              pressed && styles.pressed,
            ]}
          >
            <Ionicons name={chip.icon} size={15} color={theme.textSecondary} />
            <ThemedText style={[styles.chipLabel, { color: theme.textSecondary }]} numberOfLines={1}>
              {chip.label}
            </ThemedText>
            <Ionicons name="arrow-forward" size={12} color={theme.textSecondary} />
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { borderBottomWidth: StyleSheet.hairlineWidth },
  strip: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.one + 2,
    gap: 8,
  },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
  },
  pressed: { opacity: 0.65, transform: [{ scale: 0.96 }] },
  chipLabel: { fontSize: 12, lineHeight: 15, fontWeight: "600" },
  divider: {
    width: StyleSheet.hairlineWidth,
    height: 24,
    alignSelf: "center",
  },
  skeleton: {
    width: 68,
    height: 32,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
});
