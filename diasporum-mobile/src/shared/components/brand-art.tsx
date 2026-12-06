/**
 * Brand artwork shared by the splash, welcome and completion screens: the solid
 * "D" mark and the faint orbit rings around it.
 */

import React from 'react';
import { StyleSheet, View, type DimensionValue } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';

/** Tight bounds of the mark, so it centres on what is drawn. */
const MARK_BOUNDS = { x: 2, y: 1, width: 22, height: 33 } as const;

export function SolidMark({ height, color }: { height: number; color: string }) {
  const { x, y, width: w, height: h } = MARK_BOUNDS;
  return (
    <Svg width={(height * w) / h} height={height} viewBox={`${x} ${y} ${w} ${h}`}>
      <Circle cx="7.5" cy="6" r="5" fill={color} />
      <Path
        fillRule="evenodd"
        d="M2 13h11.5a10.5 10.5 0 0 1 0 21H2Z M8.5 19.5h5a4 4 0 0 1 0 8h-5Z"
        fill={color}
      />
    </Svg>
  );
}

export interface Ring {
  readonly size: number;
  readonly opacity: number;
}

export interface OrbitDot {
  readonly x: number;
  readonly y: number;
  readonly size: number;
  readonly opacity: number;
}

/**
 * Concentric rings centred horizontally at {@code top}. Dots are placed
 * relative to that centre. Purely decorative.
 */
export function Orbits({
  rings,
  dots = [],
  color,
  top = '50%',
}: {
  rings: readonly Ring[];
  dots?: readonly OrbitDot[];
  color: string;
  top?: DimensionValue;
}) {
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.anchor, { top }]}>
      {rings.map((ring) => (
        <View
          key={ring.size}
          style={{
            position: 'absolute',
            left: -ring.size / 2,
            top: -ring.size / 2,
            width: ring.size,
            height: ring.size,
            borderRadius: ring.size / 2,
            borderWidth: 1,
            borderColor: color,
            opacity: ring.opacity,
          }}
        />
      ))}
      {dots.map((dot) => (
        <View
          key={`${dot.x}:${dot.y}`}
          style={{
            position: 'absolute',
            left: dot.x - dot.size / 2,
            top: dot.y - dot.size / 2,
            width: dot.size,
            height: dot.size,
            borderRadius: dot.size / 2,
            backgroundColor: color,
            opacity: dot.opacity,
          }}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  anchor: { position: 'absolute', left: '50%', width: 0, height: 0 },
});
