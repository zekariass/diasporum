/**
 * Diasporum brand lockup — vector "D" mark (a person: head + body bowl)
 * plus the lowercase wordmark. Pure SVG + text, so it follows the theme
 * and stays crisp at any size.
 */

import React from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Path, Stop } from 'react-native-svg';

import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';

export function BrandMark({ size = 30 }: { size?: number }) {
  const theme = useTheme();
  return (
    <Svg width={size} height={size * (34 / 30)} viewBox="0 0 30 34">
      <Defs>
        <LinearGradient id="dMark" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor={theme.primaryLight} />
          <Stop offset="1" stopColor={theme.primaryDark} />
        </LinearGradient>
      </Defs>
      <Circle cx="7.5" cy="6" r="5" fill={theme.primaryLight} />
      <Path
        fillRule="evenodd"
        d="M2 13h11.5a10.5 10.5 0 0 1 0 21H2Z M8.5 19.5h5a4 4 0 0 1 0 8h-5Z"
        fill="url(#dMark)"
      />
    </Svg>
  );
}

export function BrandLogo({ size = 'md' }: { size?: 'sm' | 'md' | 'lg' }) {
  const mark = size === 'lg' ? 36 : size === 'sm' ? 24 : 30;
  const font = size === 'lg' ? 30 : size === 'sm' ? 20 : 25;
  return (
    <View
      style={styles.row}
      accessible
      accessibilityRole="header"
      accessibilityLabel="Diasporum">
      <BrandMark size={mark} />
      <ThemedText style={[styles.word, { fontSize: font, lineHeight: font * 1.2 }]}>
        diasporum
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  word: { fontWeight: '800', letterSpacing: -0.6 },
});
