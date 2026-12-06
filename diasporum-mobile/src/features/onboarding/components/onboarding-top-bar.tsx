/**
 * Onboarding header: back chevron, a bar per step and "n of 3" (about you →
 * your two countries → your community).
 */

import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';
import { Spacing } from '@/shared/theme/spacing';

export const ONBOARDING_STEP_LABELS = ['About you', 'Your countries', 'Your community'] as const;

export const ONBOARDING_STEP_COUNT = ONBOARDING_STEP_LABELS.length;

export function StepIndicator({ current }: { current: number }) {
  const theme = useTheme();
  const total = ONBOARDING_STEP_COUNT;
  return (
    <View
      style={styles.segments}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={`Step ${current + 1} of ${total}: ${ONBOARDING_STEP_LABELS[current]}`}
      accessibilityValue={{ min: 1, max: total, now: current + 1 }}>
      {ONBOARDING_STEP_LABELS.map((label, i) => (
        <View
          key={label}
          style={[styles.segment, { backgroundColor: i <= current ? theme.primary : theme.primarySurface }]}
        />
      ))}
    </View>
  );
}

export function OnboardingTopBar({ step, onBack }: { step: number; onBack?: () => void }) {
  const theme = useTheme();
  return (
    <View style={styles.container}>
      <View style={styles.side}>
        {onBack ? (
          <Pressable
            onPress={onBack}
            hitSlop={12}
            style={({ pressed }) => [styles.back, pressed && styles.pressed]}
            accessibilityRole="button"
            accessibilityLabel="Go back">
            <Ionicons name="chevron-back" size={24} color={theme.text} />
          </Pressable>
        ) : null}
      </View>
      <View style={styles.center}>
        <StepIndicator current={step} />
      </View>
      <View style={[styles.side, styles.count]}>
        <ThemedText style={styles.caption} themeColor="textTertiary">
          {step + 1} of {ONBOARDING_STEP_COUNT}
        </ThemedText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 56,
    paddingHorizontal: Spacing.three,
  },
  side: { width: 48 },
  back: { alignSelf: 'flex-start', padding: Spacing.one },
  pressed: { opacity: 0.5 },
  center: { flex: 1, alignItems: 'center' },
  count: { alignItems: 'flex-end' },
  caption: { fontSize: 13, lineHeight: 18 },
  segments: { flexDirection: 'row', gap: 6 },
  segment: { width: 48, height: 6, borderRadius: 3 },
});
