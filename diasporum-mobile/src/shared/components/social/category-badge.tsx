/** Category badge (Figma "Badge"): accent text on the matching `-subtle` tint. */
import React from 'react';
import { StyleSheet, View } from 'react-native';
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
      <ThemedText style={[TextStyles.badge, { color: fg }]} numberOfLines={1}>
        {name}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    alignSelf: 'flex-start',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: BorderRadius.full,
  },
});
