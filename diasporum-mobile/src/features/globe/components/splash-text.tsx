/** Name and tagline under the globe while the app starts. */
import React, { useEffect } from 'react';
import { StyleSheet } from 'react-native';
import Animated, { useSharedValue } from 'react-native-reanimated';

import { GlobePalette } from '@/constants/colors';

import { useGlobeFrame } from '../hooks/use-globe-frame';
import { splashLayout } from '../layout';
import { GlobeText } from './globe-text';
import { leaveTiming, Rise, useLeavingStyle } from './motion';

export function SplashText({ leaving, status }: { leaving: boolean; status: string | null }) {
  const { nameTop, lineTop } = splashLayout(useGlobeFrame());
  const gone = useSharedValue(0);
  const fading = useLeavingStyle(gone);

  useEffect(() => {
    if (leaving) gone.set(leaveTiming());
  }, [leaving, gone]);

  return (
    <Animated.View style={[StyleSheet.absoluteFill, fading]} pointerEvents="none">
      <Rise delay={2300} style={[styles.row, { top: nameTop }]}>
        <GlobeText style={styles.name} accessibilityRole="header">diasporum</GlobeText>
      </Rise>
      {status ? (
        <Rise key={status} style={[styles.row, { top: lineTop }]}>
          <GlobeText style={styles.line} accessibilityLiveRegion="polite">{status}</GlobeText>
        </Rise>
      ) : (
        <Rise delay={2550} style={[styles.row, { top: lineTop }]}>
          <GlobeText style={styles.line}>Your people, wherever you are</GlobeText>
        </Rise>
      )}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  row: { position: 'absolute', left: 24, right: 24 },
  name: { fontSize: 36, lineHeight: 44, fontWeight: '700', letterSpacing: -1, textAlign: 'center' },
  line: { fontSize: 16, lineHeight: 24, textAlign: 'center', color: GlobePalette.softText },
});
