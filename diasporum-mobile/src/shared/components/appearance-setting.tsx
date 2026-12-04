import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import type { ThemeTokens } from '@/constants/theme';
import { useThemedStyles } from '@/hooks/use-themed-styles';
import { Spacing } from '@/shared/theme/spacing';
import { THEME_PREFERENCE_OPTIONS, type ThemePreference } from '@/shared/theme/theme-preference';
import { useThemePreference } from '@/shared/theme/theme-provider';

const LABELS: Record<ThemePreference, string> = {
  system: 'System',
  light: 'Light',
  dark: 'Dark',
};

/** System / Light / Dark segmented control bound to the persisted theme preference. */
export function AppearanceSetting() {
  const { preference, setPreference } = useThemePreference();
  const styles = useThemedStyles(createStyles);

  return (
    <View>
      <ThemedText style={styles.heading}>Appearance</ThemedText>
      <View style={styles.track} accessibilityRole="radiogroup">
        {THEME_PREFERENCE_OPTIONS.map((option) => {
          const selected = option === preference;
          return (
            <Pressable
              key={option}
              onPress={() => setPreference(option)}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
              accessibilityLabel={`${LABELS[option]} appearance`}
              style={[styles.segment, selected && styles.segmentSelected]}
            >
              <ThemedText style={[styles.label, selected && styles.labelSelected]}>
                {LABELS[option]}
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
    heading: {
      fontSize: 13,
      lineHeight: 18,
      fontWeight: '600',
      letterSpacing: 0.4,
      textTransform: 'uppercase',
      color: theme.textSecondary,
    },
    track: {
      flexDirection: 'row',
      marginTop: Spacing.two,
      padding: 4,
      borderRadius: 999,
      backgroundColor: theme.selected,
    },
    segment: {
      flex: 1,
      minHeight: 40,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 999,
    },
    segmentSelected: { backgroundColor: theme.inverseBackground },
    label: { fontWeight: '600', color: theme.textSecondary },
    labelSelected: { color: theme.inverseText },
  });
