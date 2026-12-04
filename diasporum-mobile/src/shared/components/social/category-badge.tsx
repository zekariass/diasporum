/** Category badge (Figma "Badge"): accent text on the matching `-subtle` tint. */
import React, { type ComponentProps } from 'react';
import { StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';
import type { ThemeTokens } from '@/constants/theme';
import { BorderRadius } from '@/shared/theme/spacing';
import { TextStyles } from '@/shared/theme/text-styles';

type Accent = 'General' | 'Questions' | 'Help' | 'Jobs' | 'Property' | 'Vehicles' | 'Services' | 'SpareBag' | 'Polls' | 'Events' | 'Shop';

const KEYWORDS: [RegExp, Accent][] = [
  [/question/i, 'Questions'],
  [/help/i, 'Help'],
  [/job|career/i, 'Jobs'],
  [/propert|housing|rent/i, 'Property'],
  [/vehicle|car/i, 'Vehicles'],
  [/service/i, 'Services'],
  [/spare|bag|parcel/i, 'SpareBag'],
  [/poll/i, 'Polls'],
  [/event/i, 'Events'],
  [/shop|market|sale/i, 'Shop'],
];

/** Icon per category, as drawn in the Figma badge and filter chips. */
export const CATEGORY_ICON: Record<Accent, ComponentProps<typeof Ionicons>['name']> = {
  General: 'chatbubble-outline',
  Questions: 'help-circle-outline',
  Help: 'hand-left-outline',
  Jobs: 'briefcase-outline',
  Property: 'business-outline',
  Vehicles: 'car-outline',
  Services: 'construct-outline',
  SpareBag: 'airplane-outline',
  Polls: 'bar-chart-outline',
  Events: 'calendar-outline',
  Shop: 'bag-outline',
};

export function categoryAccent(name: string): Accent {
  return KEYWORDS.find(([re]) => re.test(name))?.[1] ?? 'General';
}

/** True for posts that should show a badge (everything except General). */
export function showsCategoryBadge(name?: string | null): name is string {
  return !!name && !/^general$/i.test(name.trim());
}

export function CategoryBadge({ name }: { name: string }) {
  const theme = useTheme();
  const accent = categoryAccent(name);
  const fg = theme[`category${accent}` as keyof ThemeTokens];
  const bg = theme[`category${accent}Subtle` as keyof ThemeTokens];
  return (
    <View testID="category-badge" style={[styles.badge, { backgroundColor: bg }]}>
      <Ionicons name={CATEGORY_ICON[accent]} size={12} color={fg} />
      <ThemedText style={[TextStyles.badge, { color: fg }]} numberOfLines={1}>
        {name}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: BorderRadius.full,
  },
});
