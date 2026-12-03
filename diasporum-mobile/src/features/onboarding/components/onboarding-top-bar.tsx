/**
 * Onboarding header: round back button, centred "Create your profile" title
 * with a "Step N of 5" caption, and a segmented progress bar covering the
 * whole flow (name → username → origin → home → community).
 */

import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';
import { Spacing } from '@/shared/theme/spacing';

export const ONBOARDING_STEP_LABELS = [
  'Your name',
  'Your username',
  'Your roots',
  'Where you live',
  'Your community',
] as const;

export const ONBOARDING_STEP_COUNT = ONBOARDING_STEP_LABELS.length;

export function StepIndicator({ current }: { current: number }) {
  const theme = useTheme();
  const total = ONBOARDING_STEP_COUNT;
  return (
    <View
      style={styles.segments}
      accessibilityRole="progressbar"
      accessibilityLabel={`Step ${current + 1} of ${total}: ${ONBOARDING_STEP_LABELS[current]}`}
      accessibilityValue={{ min: 1, max: total, now: current + 1 }}>
      {ONBOARDING_STEP_LABELS.map((label, i) => (
        <View
          key={label}
          style={[
            styles.segment,
            { backgroundColor: i <= current ? theme.primary : theme.primarySurface },
            i === current && styles.segmentActive,
          ]}
        />
      ))}
    </View>
  );
}

export function OnboardingTopBar({
  step,
  onBack,
  title = 'Create your profile',
}: {
  step: number;
  onBack?: () => void;
  title?: string;
}) {
  const theme = useTheme();
  return (
    <View style={styles.container}>
      <View style={styles.titleRow}>
        <View style={styles.side}>
          {onBack ? (
            <Pressable
              onPress={onBack}
              hitSlop={8}
              style={({ pressed }) => [
                styles.back,
                { backgroundColor: theme.background, borderColor: theme.border },
                pressed && styles.pressed,
              ]}
              accessibilityRole="button"
              accessibilityLabel="Go back">
              <Ionicons name="arrow-back" size={20} color={theme.text} />
            </Pressable>
          ) : null}
        </View>
        <View style={styles.center}>
          <ThemedText style={styles.title} accessibilityRole="header">{title}</ThemedText>
          <ThemedText style={styles.caption} themeColor="textSecondary">
            Step {step + 1} of {ONBOARDING_STEP_COUNT}
          </ThemedText>
        </View>
        <View style={styles.side} />
      </View>
      <StepIndicator current={step} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { paddingHorizontal: Spacing.four, paddingTop: Spacing.two, gap: Spacing.three },
  titleRow: { flexDirection: 'row', alignItems: 'center' },
  side: { width: 40 },
  back: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: { opacity: 0.6 },
  center: { flex: 1, alignItems: 'center' },
  title: { fontSize: 16, lineHeight: 21, fontWeight: '700' },
  caption: { fontSize: 12, lineHeight: 16 },
  segments: { flexDirection: 'row', gap: 6 },
  segment: { flex: 1, height: 6, borderRadius: 3 },
  segmentActive: { flex: 1.6 },
});
