/** A screen over the globe: clear background, night colours, moving text. */
import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import Animated from 'react-native-reanimated';

import { GlobePalette, GlobeTokens } from '@/constants/colors';
import { ThemeContext, useThemePreference } from '@/shared/theme/theme-provider';

import { useGlobeStage } from '../globe-stage';
import { useGlobeFrame } from '../hooks/use-globe-frame';
import { useGlobeScene } from '../hooks/use-globe-scene';
import { GLOBE_COLUMN, GLOBE_MARGIN, splashLayout } from '../layout';
import type { GlobeScene } from '../scenes';
import { GlobeText } from './globe-text';
import { Rise, useGlobeTransition, useLeavingStyle, type GlobeTransition } from './motion';


/** Shared components (sheets, fields, toggles) pick up the night colours inside. */
export function GlobeTheme({ children }: { children: React.ReactNode }) {
  const { preference, setPreference } = useThemePreference();
  const value = useMemo(
    () => ({ preference, setPreference, scheme: 'dark' as const, tokens: GlobeTokens }),
    [preference, setPreference],
  );
  return <ThemeContext value={value}>{children}</ThemeContext>;
}

export function GlobeScreen({
  scene,
  transition,
  children,
}: {
  scene: GlobeScene | null;
  transition: GlobeTransition;
  children: React.ReactNode;
}) {
  const { ready } = useGlobeStage();
  useGlobeScene(scene);
  const leaving = useLeavingStyle(transition.gone);
  return (
    <GlobeTheme>
      <StatusBar style="light" />
      <Animated.View style={[styles.fill, leaving]}>
        {ready ? <React.Fragment key={transition.visit}>{children}</React.Fragment> : null}
      </Animated.View>
    </GlobeTheme>
  );
}

/** A block of a globe screen, `top` or `bottom` points from the edge. */
export function GlobeBlock({
  top,
  bottom,
  children,
}: {
  top?: number;
  bottom?: number;
  children: React.ReactNode;
}) {
  return (
    <View style={[styles.block, { top, bottom }]} pointerEvents="box-none">
      <View style={styles.column} pointerEvents="box-none">{children}</View>
    </View>
  );
}

const IDLE: GlobeScene = { kind: 'idle' };

/** The turning globe with a line of text, while something loads. */
export function GlobeStatus({ message, keepScene = false }: { message: string; keepScene?: boolean }) {
  const transition = useGlobeTransition();
  const { lineTop } = splashLayout(useGlobeFrame());
  return (
    <GlobeScreen scene={keepScene ? null : IDLE} transition={transition}>
      <GlobeBlock top={lineTop}>
        <Rise delay={300}>
          <View accessible accessibilityRole="progressbar" accessibilityLabel={message}>
            <GlobeText style={styles.status}>{message}</GlobeText>
          </View>
        </Rise>
      </GlobeBlock>
    </GlobeScreen>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  block: { position: 'absolute', left: GLOBE_MARGIN, right: GLOBE_MARGIN, alignItems: 'center' },
  column: { width: '100%', maxWidth: GLOBE_COLUMN },
  status: { fontSize: 16, lineHeight: 24, textAlign: 'center', color: GlobePalette.softText },
});
