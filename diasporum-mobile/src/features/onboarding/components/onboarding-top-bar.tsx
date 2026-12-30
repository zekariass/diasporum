/**
 * Onboarding header: back chevron, a bar per step and "n of 3" (about you →
 * your two countries → your community).
 */

import React from 'react';
import { StyleSheet, View } from 'react-native';

import { GlobePalette } from '@/constants/colors';
import { t } from '@/core/i18n';
import { BackButton } from '@/features/globe/components/back-button';
import { GlobeText } from '@/features/globe/components/globe-text';
import { useGlobeFrame } from '@/features/globe/hooks/use-globe-frame';
import { screenLayout } from '@/features/globe/layout';

export const ONBOARDING_STEP_LABELS = [
  'onboarding.stepAboutYou',
  'onboarding.stepCountries',
  'onboarding.stepCommunity',
] as const;

export const ONBOARDING_STEP_COUNT = ONBOARDING_STEP_LABELS.length;

export function StepIndicator({ current }: { current: number }) {
  const total = ONBOARDING_STEP_COUNT;
  return (
    <View
      style={styles.segments}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={t('onboarding.stepProgress', {
        current: current + 1,
        total,
        label: t(ONBOARDING_STEP_LABELS[current]),
      })}
      accessibilityValue={{ min: 1, max: total, now: current + 1 }}>
      {ONBOARDING_STEP_LABELS.map((label, i) => (
        <View
          key={label}
          style={[styles.segment, { backgroundColor: i <= current ? GlobePalette.light : GlobePalette.idle }]}
        />
      ))}
    </View>
  );
}

export function OnboardingTopBar({ step, onBack }: { step: number; onBack?: () => void }) {
  const { headerTop } = screenLayout(useGlobeFrame());
  return (
    <View style={[styles.container, { top: headerTop }]}>
      {onBack ? (
        <BackButton onPress={onBack} />
      ) : (
        <View style={styles.back} />
      )}
      <StepIndicator current={step} />
      <GlobeText style={styles.count} numberOfLines={1}>
        {t('onboarding.stepCount', { current: step + 1, total: ONBOARDING_STEP_COUNT })}
      </GlobeText>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    left: 14,
    right: 24,
    height: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  back: { width: 44, height: 44 },
  segments: { flexDirection: 'row', gap: 6 },
  segment: { width: 44, height: 5, borderRadius: 3 },
  count: {
    minWidth: 44,
    textAlign: 'right',
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '500',
    color: GlobePalette.mutedText,
  },
});
