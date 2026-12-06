import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { useTheme } from '@/hooks/use-theme';
import { StaticColors } from '@/constants/theme';

type Tone = 'brand' | 'success' | 'error';

/** Large centred disc and halo used on status screens (email sent, verified, failed). */
export function StatusIllustration({
  icon,
  tone = 'brand',
}: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  tone?: Tone;
}) {
  const theme = useTheme();
  const color = tone === 'success' ? theme.success : tone === 'error' ? theme.error : theme.primary;
  const surface =
    tone === 'success' ? theme.successSurface : tone === 'error' ? theme.errorSurface : theme.primarySurface;
  return (
    <View style={styles.wrap} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View style={[styles.ring, { backgroundColor: surface }]}>
        <View style={[styles.core, { backgroundColor: color }]}>
          <Ionicons
            name={icon}
            size={44}
            color={tone === 'brand' ? theme.textOnBrand : StaticColors.white}
          />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center' },
  ring: { width: 160, height: 160, borderRadius: 80, alignItems: 'center', justifyContent: 'center' },
  core: { width: 108, height: 108, borderRadius: 54, alignItems: 'center', justifyContent: 'center' },
});
