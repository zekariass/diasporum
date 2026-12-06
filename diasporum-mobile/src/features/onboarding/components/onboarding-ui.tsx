/**
 * Visual building blocks shared by the onboarding screens: the step heading,
 * the roots-to-now journey band and tappable suggestion chips.
 */

import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';
import { BorderRadius, Elevation, Spacing } from '@/shared/theme/spacing';

export function StepHeading({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <View style={styles.heading}>
      <ThemedText style={styles.title} accessibilityRole="header">{title}</ThemedText>
      {subtitle ? (
        <ThemedText style={styles.subtitle} themeColor="textSecondary">{subtitle}</ThemedText>
      ) : null}
    </View>
  );
}

function Stop({ flag, caption }: { flag: string | null | undefined; caption: string }) {
  const theme = useTheme();
  return (
    <View style={styles.stop}>
      <View style={[styles.disc, { backgroundColor: theme.surfaceRaised }]}>
        <ThemedText style={styles.discFlag}>{flag ?? '🌍'}</ThemedText>
      </View>
      <ThemedText style={styles.stopCaption} themeColor="textSecondary">{caption}</ThemedText>
    </View>
  );
}

/** The two chosen countries joined by a travel arc. Decorative: the fields say the same. */
export function JourneyBand({
  originFlag,
  currentFlag,
}: {
  originFlag: string | null | undefined;
  currentFlag: string | null | undefined;
}) {
  const theme = useTheme();
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.band, { backgroundColor: theme.primarySurface }]}>
      <Stop flag={originFlag} caption="Roots" />
      <View style={styles.arc}>
        <Svg width="100%" height={44} viewBox="0 0 170 44" preserveAspectRatio="none">
          <Path
            d="M2 42C45 -10 125 -10 168 42"
            fill="none"
            stroke={theme.primary}
            strokeWidth={2}
            strokeDasharray="2 6"
            strokeLinecap="round"
          />
        </Svg>
      </View>
      <Stop flag={currentFlag} caption="Now" />
    </View>
  );
}

export function SuggestionChip({
  label,
  onPress,
  accessibilityLabel,
}: {
  label: string;
  onPress: () => void;
  accessibilityLabel?: string;
}) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      style={({ pressed }) => [
        styles.chip,
        { backgroundColor: pressed ? theme.primarySurface : theme.canvas, borderColor: theme.border },
      ]}>
      <ThemedText style={styles.chipText}>{label}</ThemedText>
    </Pressable>
  );
}

const DISC = 64;

const styles = StyleSheet.create({
  heading: { gap: Spacing.two },
  title: { fontSize: 28, lineHeight: 34, fontWeight: '800', letterSpacing: -0.6 },
  subtitle: { fontSize: 15, lineHeight: 22 },

  band: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: BorderRadius.xl,
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.four,
  },
  stop: { alignItems: 'center', gap: Spacing.two, width: DISC },
  disc: {
    width: DISC,
    height: DISC,
    borderRadius: DISC / 2,
    alignItems: 'center',
    justifyContent: 'center',
    ...Elevation[2],
  },
  discFlag: { fontSize: 32, lineHeight: 42 },
  stopCaption: { fontSize: 13, lineHeight: 18, fontWeight: '600' },
  arc: { flex: 1, marginBottom: Spacing.five },

  chip: {
    borderWidth: 1,
    borderRadius: BorderRadius.full,
    paddingHorizontal: Spacing.three,
    paddingVertical: 7,
  },
  chipText: { fontSize: 13, lineHeight: 18, fontWeight: '600' },
});
