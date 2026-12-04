/**
 * Visual building blocks shared by the onboarding screens: the soft brand
 * gradient behind the header, the per-step hero (icon or flag, title,
 * subtitle) and tappable suggestion chips.
 */

import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';

import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';
import { BorderRadius, Spacing } from '@/shared/theme/spacing';
import { StaticColors } from '@/constants/theme';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

/** Brand-tinted wash that fades into the page behind the onboarding header. */
export function OnboardingBackdrop({ height = 300 }: { height?: number }) {
  const theme = useTheme();
  return (
    <LinearGradient
      pointerEvents="none"
      colors={[theme.primarySurface, theme.background]}
      style={[styles.backdrop, { height }]}
    />
  );
}

/** Large icon (or flag) badge with the step's question and explanation. */
export function StepHero({
  icon,
  flag,
  title,
  subtitle,
}: {
  icon: IconName;
  /** When set, the badge shows this flag emoji instead of the icon. */
  flag?: string | null;
  title: string;
  subtitle: string;
}) {
  const theme = useTheme();
  return (
    <View style={styles.hero}>
      <View style={[styles.badgeRing, { backgroundColor: theme.primarySurface }]}>
        <View style={[styles.badge, { backgroundColor: flag ? theme.background : theme.primary }]}>
          {flag ? (
            <ThemedText style={styles.badgeFlag}>{flag}</ThemedText>
          ) : (
            <Ionicons name={icon} size={30} color={StaticColors.white} />
          )}
        </View>
      </View>
      <ThemedText style={styles.title} accessibilityRole="header">{title}</ThemedText>
      <ThemedText style={styles.subtitle} themeColor="textSecondary">{subtitle}</ThemedText>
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
        { backgroundColor: pressed ? theme.primarySurface : theme.background, borderColor: theme.primaryLight },
      ]}>
      <ThemedText style={[styles.chipText, { color: theme.primary }]}>{label}</ThemedText>
    </Pressable>
  );
}

/** Small rounded pill with a leading icon, e.g. "Your roots: 🇪🇹 Ethiopia". */
export function InfoPill({ icon, children }: { icon: IconName; children: React.ReactNode }) {
  const theme = useTheme();
  return (
    <View style={[styles.pill, { backgroundColor: theme.backgroundElement }]}>
      <Ionicons name={icon} size={14} color={theme.textSecondary} />
      <ThemedText style={styles.pillText} themeColor="textSecondary" numberOfLines={1}>
        {children}
      </ThemedText>
    </View>
  );
}

const BADGE = 72;

const styles = StyleSheet.create({
  backdrop: { position: 'absolute', top: 0, left: 0, right: 0 },

  hero: { gap: Spacing.two },
  badgeRing: {
    width: BADGE + 16,
    height: BADGE + 16,
    borderRadius: (BADGE + 16) / 2,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.two,
  },
  badge: {
    width: BADGE,
    height: BADGE,
    borderRadius: BADGE / 2,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  badgeFlag: { fontSize: 44, lineHeight: 54 },
  title: { fontSize: 28, lineHeight: 34, fontWeight: '800', letterSpacing: -0.6 },
  subtitle: { fontSize: 15, lineHeight: 22 },

  chip: {
    borderWidth: 1,
    borderRadius: BorderRadius.full,
    paddingHorizontal: Spacing.three,
    paddingVertical: 7,
  },
  chipText: { fontSize: 14, lineHeight: 18, fontWeight: '600' },

  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 6,
    paddingHorizontal: Spacing.three - 4,
    paddingVertical: 6,
    borderRadius: BorderRadius.full,
    maxWidth: '100%',
  },
  pillText: { fontSize: 13, lineHeight: 18, fontWeight: '600', flexShrink: 1 },
});
