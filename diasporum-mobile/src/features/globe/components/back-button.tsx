import React from 'react';
import { Pressable, StyleSheet } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { GlobePalette } from '@/constants/colors';
import { t } from '@/core/i18n';

/** Back chevron in the header of a globe screen. */
export function BackButton({ onPress }: { onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      hitSlop={8}
      style={({ pressed }) => [styles.back, pressed && styles.pressed]}
      accessibilityRole="button"
      accessibilityLabel={t('common.back')}>
      <Svg width={24} height={24} viewBox="0 0 24 24">
        <Path
          d="M15 5l-7 7 7 7"
          fill="none"
          stroke={GlobePalette.white}
          strokeWidth={2.4}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </Svg>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  back: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.5 },
});
