/**
 * CategoryFilterBar — Figma "Category chips": an "All" chip plus one pill per
 * backend FEED category. The selected pill inverts to ink; violet stays reserved
 * for primary actions. "General" has no chip of its own — it is what "All" shows.
 *
 * Stateless: the caller owns the selected category id.
 */
import React, { type ComponentProps } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { CATEGORY_ICON, categoryAccent } from "@/shared/components/social/category-badge";
import { BorderRadius, Space } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import type { CategoryView } from "../types/feed-types";

type IconName = ComponentProps<typeof Ionicons>["name"];

function iconFor(category: CategoryView): IconName {
  const accent = categoryAccent(category.name);
  if (accent !== "General") return CATEGORY_ICON[accent];
  return (category.iconKey ?? "pricetag-outline") as IconName;
}

export function CategoryFilterBar({
  categories,
  loading,
  selectedCategoryId,
  onSelect,
}: {
  categories: CategoryView[];
  loading: boolean;
  selectedCategoryId: string | null;
  onSelect: (categoryId: string | null) => void;
}) {
  const theme = useTheme();

  const chip = (key: string, label: string, icon: IconName | null, active: boolean, onPress: () => void) => {
    const color = active ? theme.inverseText : theme.text;
    return (
      <Pressable
        key={key}
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ selected: active }}
        hitSlop={{ top: 6, bottom: 6 }}
        style={({ pressed }) => [
          styles.chip,
          active
            ? { backgroundColor: theme.inverseBackground, borderColor: theme.inverseBackground }
            : { borderColor: theme.border },
          pressed && styles.pressed,
        ]}
      >
        {icon ? <Ionicons name={icon} size={16} color={color} /> : null}
        <ThemedText style={[TextStyles.labelSmall, { color }]} numberOfLines={1}>
          {label}
        </ThemedText>
      </Pressable>
    );
  };

  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.strip}>
      {chip("all", "All", null, selectedCategoryId == null, () => onSelect(null))}
      {loading
        ? [0, 1, 2].map((i) => (
            <View key={`skel-${i}`} style={[styles.skeleton, { backgroundColor: theme.backgroundElement }]}>
              <ActivityIndicator size={12} color={theme.textSecondary} />
            </View>
          ))
        : categories
            .filter((c) => c.categoryCode !== "GENERAL" && !/^general$/i.test(c.name))
            .map((c) =>
              chip(c.id, c.name, iconFor(c), selectedCategoryId === c.id, () =>
                onSelect(selectedCategoryId === c.id ? null : c.id),
              ),
            )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  strip: {
    flexDirection: "row",
    alignItems: "center",
    gap: Space.sm,
    paddingHorizontal: Space.lg,
    paddingVertical: Space.md,
  },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: Space.xs,
    height: 32,
    paddingHorizontal: Space.md,
    borderRadius: BorderRadius.full,
    borderWidth: 1,
  },
  skeleton: {
    width: 68,
    height: 32,
    borderRadius: BorderRadius.full,
    alignItems: "center",
    justifyContent: "center",
  },
  pressed: { opacity: 0.65 },
});
