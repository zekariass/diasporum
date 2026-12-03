import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { useTheme } from '@/hooks/use-theme';

type Tone = 'brand' | 'success' | 'error';

/** Large ringed icon used on status screens (email sent, verified, failed). */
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
        <View style={[styles.core, { backgroundColor: theme.background }]}>
          <Ionicons name={icon} size={34} color={color} />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'flex-start' },
  ring: { width: 88, height: 88, borderRadius: 44, alignItems: 'center', justifyContent: 'center' },
  core: { width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center' },
});
