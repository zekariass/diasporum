/**
 * Soft wave edge used to blend artwork into the screen background and as a
 * decorative footer. Stretches to its container's width.
 */

import React from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Path } from 'react-native-svg';

const PATHS = {
  /** Fills the area below the curve — sits on the bottom edge of an image. */
  bottom: 'M0 22 C 90 48, 220 -4, 400 20 L400 48 L0 48 Z',
  /** Fills the area above the curve — sits on the top edge of an image. */
  top: 'M0 0 L400 0 L400 14 C 300 34, 140 -6, 0 22 Z',
} as const;

export function WaveEdge({
  color,
  accent,
  edge = 'bottom',
  height = 40,
  style,
}: {
  color: string;
  /** Optional second, offset wave drawn behind the main one. */
  accent?: string;
  edge?: keyof typeof PATHS;
  height?: number;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View
      pointerEvents="none"
      style={[styles.wrap, edge === 'bottom' ? styles.bottom : styles.top, { height }, style]}>
      <Svg width="100%" height="100%" viewBox="0 0 400 48" preserveAspectRatio="none">
        {accent ? (
          <Path
            d={edge === 'bottom'
              ? 'M0 10 C 120 40, 260 -10, 400 8 L400 48 L0 48 Z'
              : 'M0 0 L400 0 L400 26 C 280 44, 120 0, 0 30 Z'}
            fill={accent}
          />
        ) : null}
        <Path d={PATHS[edge]} fill={color} />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0 },
  bottom: { bottom: -1 },
  top: { top: -1 },
});
