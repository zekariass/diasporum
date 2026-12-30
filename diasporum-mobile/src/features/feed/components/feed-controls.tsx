/**
 * FeedFilterChips — Home's single chip row (concept "02 · Home"): the feed
 * scopes (For you / Following / Latest, one always selected, filled ink) and
 * then the community's FEED categories (Questions, Help, Poll…). A category
 * chip toggles: tap it again to see every category. "General" has no chip of
 * its own — it is what no category shows. The selected category takes its
 * accent colour, so it never reads as a second scope.
 *
 * Stateless: the caller owns the mode and the selected category id.
 */
import React from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from "react-native";

import { ThemedText } from "@/components/themed-text";
import type { ThemeTokens } from "@/constants/theme";
import { t, type TranslationKey } from "@/core/i18n";
import { useTheme } from "@/hooks/use-theme";
import { categoryAccent } from "@/shared/components/social/category-badge";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import { haptic } from "@/shared/utils/haptics";
import type { CategoryView, FeedMode } from "../types/feed-types";

export const FEED_MODES: { key: FeedMode; label: TranslationKey }[] = [
  { key: "FOR_YOU", label: "home.modeForYou" },
  { key: "FOLLOWING", label: "home.modeFollowing" },
  { key: "LATEST", label: "home.modeLatest" },
];

/** Categories that get a chip — everything but General. */
export function chipCategories(categories: CategoryView[]): CategoryView[] {
  return categories.filter((c) => c.categoryCode !== "GENERAL" && !/^general$/i.test(c.name));
}

export function FeedFilterChips({
  mode,
  onModeChange,
  categories,
  categoriesLoading = false,
  showCategories = true,
  selectedCategoryId,
  onCategoryChange,
}: {
  mode: FeedMode;
  onModeChange: (mode: FeedMode) => void;
  categories: CategoryView[];
  categoriesLoading?: boolean;
  /** Categories belong to one community — hidden in the merged view. */
  showCategories?: boolean;
  selectedCategoryId: string | null;
  onCategoryChange: (categoryId: string | null) => void;
}) {
  const theme = useTheme();
  const shown = showCategories ? chipCategories(categories) : [];

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.row}
      accessibilityLabel={t("home.feedFilters")}
    >
      {FEED_MODES.map((m) => {
        const selected = m.key === mode;
        return (
          <Pressable
            key={m.key}
            onPress={() => {
              if (!selected) haptic.selection();
              onModeChange(m.key);
            }}
            accessibilityRole="button"
            accessibilityLabel={t("home.modeFeedLabel", { mode: t(m.label) })}
            accessibilityState={{ selected }}
            hitSlop={{ top: 4, bottom: 4 }}
            style={({ pressed }) => [
              styles.chip,
              selected
                ? { backgroundColor: theme.inverseBackground, borderColor: theme.inverseBackground }
                : { backgroundColor: theme.surfaceRaised, borderColor: theme.borderDefault },
              pressed && styles.pressed,
            ]}
          >
            <ThemedText style={TextStyles.labelSmall} themeColor={selected ? "inverseText" : "textPrimary"}>
              {t(m.label)}
            </ThemedText>
          </Pressable>
        );
      })}

      {showCategories && (categoriesLoading || shown.length > 0) ? (
        <View style={[styles.divider, { backgroundColor: theme.borderDefault }]} />
      ) : null}

      {showCategories && categoriesLoading && shown.length === 0
        ? [0, 1, 2].map((i) => (
            <View key={`skel-${i}`} style={[styles.skeleton, { backgroundColor: theme.surfaceRaised }]}>
              <ActivityIndicator size={12} color={theme.textSecondary} />
            </View>
          ))
        : shown.map((c) => {
            const selected = selectedCategoryId === c.id;
            const accent = categoryAccent(c.name);
            const fg = theme[`category${accent}` as keyof ThemeTokens];
            const bg = theme[`category${accent}Subtle` as keyof ThemeTokens];
            return (
              <Pressable
                key={c.id}
                onPress={() => {
                  haptic.selection();
                  onCategoryChange(selected ? null : c.id);
                }}
                accessibilityRole="button"
                accessibilityLabel={c.name}
                accessibilityHint={selected ? t("home.showEveryCategory") : t("home.showOnlyCategory", { name: c.name })}
                accessibilityState={{ selected }}
                hitSlop={{ top: 4, bottom: 4 }}
                style={({ pressed }) => [
                  styles.chip,
                  selected
                    ? { backgroundColor: bg, borderColor: fg }
                    : { backgroundColor: theme.surfaceRaised, borderColor: theme.borderDefault },
                  pressed && styles.pressed,
                ]}
              >
                <ThemedText
                  style={[TextStyles.labelSmall, { color: selected ? fg : theme.textPrimary }]}
                  numberOfLines={1}
                >
                  {c.name}
                </ThemedText>
              </Pressable>
            );
          })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.two,
    paddingBottom: Spacing.one,
  },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 36,
    paddingHorizontal: 14,
    borderRadius: BorderRadius.full,
    borderWidth: 1,
  },
  divider: { width: StyleSheet.hairlineWidth * 2, height: 20, marginHorizontal: Spacing.half },
  skeleton: {
    width: 76,
    height: 36,
    borderRadius: BorderRadius.full,
    alignItems: "center",
    justifyContent: "center",
  },
  pressed: { opacity: 0.65 },
});
