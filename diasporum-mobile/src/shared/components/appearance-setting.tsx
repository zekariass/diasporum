import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import type { ThemeTokens } from '@/constants/theme';
import { t, type TranslationKey } from '@/core/i18n';
import { useThemedStyles } from '@/hooks/use-themed-styles';
import { BorderRadius, Spacing } from '@/shared/theme/spacing';
import { TextStyles } from '@/shared/theme/text-styles';
import { THEME_PREFERENCE_OPTIONS, type ThemePreference } from '@/shared/theme/theme-preference';
import { useThemePreference } from '@/shared/theme/theme-provider';

const LABELS: Record<ThemePreference, TranslationKey> = {
  system: 'settings.themeSystem',
  light: 'settings.themeLight',
  dark: 'settings.themeDark',
};

/** System / Light / Dark segmented control bound to the persisted theme preference. */
export function AppearanceSetting() {
  const { preference, setPreference } = useThemePreference();
  const styles = useThemedStyles(createStyles);

  return (
    <View style={styles.root}>
      <ThemedText style={styles.heading}>{t('settings.appearance')}</ThemedText>
      <View style={styles.track} accessibilityRole="radiogroup">
        {THEME_PREFERENCE_OPTIONS.map((option) => {
          const selected = option === preference;
          return (
            <Pressable
              key={option}
              onPress={() => setPreference(option)}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
              accessibilityLabel={t('settings.themeOptionLabel', { option: t(LABELS[option]) })}
              style={[styles.segment, selected && styles.segmentSelected]}
            >
              <ThemedText style={[styles.label, selected && styles.labelSelected]}>
                {t(LABELS[option])}
              </ThemedText>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const createStyles = (theme: ThemeTokens) =>
  StyleSheet.create({
    root: { paddingHorizontal: Spacing.three, paddingTop: 12, paddingBottom: Spacing.three, gap: Spacing.two },
    heading: { ...TextStyles.overline, color: theme.textSecondary },
    track: {
      flexDirection: 'row',
      gap: 2,
      padding: 2,
      borderRadius: BorderRadius.md,
      backgroundColor: theme.backgroundSelected,
    },
    segment: {
      flex: 1,
      minHeight: 32,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: BorderRadius.sm,
    },
    segmentSelected: { backgroundColor: theme.surfaceRaised, elevation: 1 },
    label: { ...TextStyles.labelSmall, color: theme.textSecondary },
    labelSelected: { color: theme.text },
  });
