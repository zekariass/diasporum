import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { GlobePalette } from '@/constants/colors';

const TONES = {
  brand: GlobePalette.light,
  success: GlobePalette.success,
  error: GlobePalette.danger,
} as const;

/** Round badge above the heading of a status screen (email sent, verified, failed). */
export function StatusIllustration({
  icon,
  tone = 'brand',
}: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  tone?: keyof typeof TONES;
}) {
  return (
    <View
      style={[styles.badge, { borderColor: TONES[tone] }]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants">
      <Ionicons name={icon} size={26} color={TONES[tone]} />
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    alignSelf: 'center',
    width: 56,
    height: 56,
    borderRadius: 28,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: GlobePalette.body,
  },
});
