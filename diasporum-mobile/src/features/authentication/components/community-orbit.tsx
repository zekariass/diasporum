/**
 * Welcome artwork: the app mark with example communities orbiting it. The names
 * are fixed illustrations — nothing is listed before sign-in — so the whole
 * piece is hidden from screen readers.
 */

import React from 'react';
import { StyleSheet, View, type ViewStyle } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { BrandPalette, StaticColors } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { Orbits, SolidMark } from '@/shared/components/brand-art';
import { BorderRadius, Elevation } from '@/shared/theme/spacing';

/** Size the artwork is laid out at before being scaled to fit. */
export const ORBIT_WIDTH = 393;
export const ORBIT_HEIGHT = 350;

const CENTER_Y = 157;
const TILE = 88;

const RINGS = [
  { size: 190, opacity: 0.24 },
  { size: 320, opacity: 0.16 },
  { size: 450, opacity: 0.1 },
] as const;

interface Example {
  readonly flag: string;
  readonly name: string;
  readonly at: ViewStyle;
  readonly tilt: number;
}

const EXAMPLES: readonly Example[] = [
  { flag: '🇪🇹', name: 'Ethiopians in UK', at: { left: 22, top: 8 }, tilt: 4 },
  { flag: '🇳🇬', name: 'Nigerians in Canada', at: { right: 24, top: 46 }, tilt: -5 },
  // Sits above the centre tile (top 113): lower than this and it covers the mark.
  { flag: '🇮🇳', name: 'Indians in Germany', at: { left: 10, top: 62 }, tilt: -3 },
  { flag: '🇵🇭', name: 'Filipinos in UAE', at: { right: 14, top: 218 }, tilt: 4 },
  { flag: '🇧🇷', name: 'Brazilians in Portugal', at: { left: 22, top: 240 }, tilt: -4 },
  { flag: '🇸🇴', name: 'Somalis in Norway', at: { left: 140, top: 300 }, tilt: 3 },
];

export function CommunityOrbit({ scale }: { scale: number }) {
  const theme = useTheme();
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ width: ORBIT_WIDTH * scale, height: ORBIT_HEIGHT * scale, alignSelf: 'center' }}>
      <View
        style={[
          styles.stage,
          {
            left: (ORBIT_WIDTH * (scale - 1)) / 2,
            top: (ORBIT_HEIGHT * (scale - 1)) / 2,
            transform: [{ scale }],
          },
        ]}>
        <Orbits rings={RINGS} color={theme.brand} top={CENTER_Y} />
        <View style={styles.tile}>
          <SolidMark height={44} color={StaticColors.white} />
        </View>
        {EXAMPLES.map((example) => (
          <View
            key={example.name}
            style={[
              styles.pill,
              example.at,
              {
                backgroundColor: theme.surfaceRaised,
                borderColor: theme.borderDefault,
                transform: [{ rotate: `${example.tilt}deg` }],
              },
            ]}>
            <ThemedText style={styles.flag}>{example.flag}</ThemedText>
            <ThemedText style={styles.name} maxFontSizeMultiplier={1}>{example.name}</ThemedText>
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  stage: { position: 'absolute', width: ORBIT_WIDTH, height: ORBIT_HEIGHT },
  tile: {
    position: 'absolute',
    left: (ORBIT_WIDTH - TILE) / 2,
    top: CENTER_Y - TILE / 2,
    width: TILE,
    height: TILE,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
    // The app icon's violet in both themes.
    backgroundColor: BrandPalette.violet600,
  },
  pill: {
    position: 'absolute',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingLeft: 10,
    paddingRight: 14,
    paddingVertical: 8,
    borderRadius: BorderRadius.full,
    borderWidth: 1,
    ...Elevation[2],
  },
  flag: { fontSize: 18, lineHeight: 24 },
  name: { fontSize: 13, lineHeight: 18, fontWeight: '600' },
});
