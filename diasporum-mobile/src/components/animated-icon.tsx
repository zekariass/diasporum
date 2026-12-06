/**
 * Diasporum branded splash overlay.
 *
 * Continues the native launch screen: the same violet and the mark in the same
 * place, with the orbit rings, name and line fading in around it.
 *
 * The overlay stays up for a short minimum window, then fades out once the real
 * boot (token restore + session load) has resolved — so a fast launch goes
 * straight to the destination and a slow launch reveals the bootstrap progress
 * screen already mounted beneath.
 */

import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, {
  Easing,
  Keyframe,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAuth } from '@/core/auth/auth-provider';
import { useSession } from '@/core/session/session-provider';
import { BrandPalette, StaticColors } from '@/constants/theme';
import { Orbits, SolidMark } from '@/shared/components/brand-art';

const MIN_DISPLAY_MS = 1800;
const EXIT_DURATION = 550;

/** Matches the native splash image in app.json, so the mark does not jump. */
const MARK_HEIGHT = 80;

const RINGS = [
  { size: 296, opacity: 0.22 },
  { size: 436, opacity: 0.14 },
  { size: 600, opacity: 0.08 },
] as const;

const PLACES = [
  { x: 105, y: -105, size: 10, opacity: 0.95 },
  { x: -195, y: 98, size: 7, opacity: 0.7 },
  { x: 150, y: 158, size: 6, opacity: 0.5 },
  { x: -105, y: -281, size: 5, opacity: 0.45 },
] as const;

// ─── Keyframes (defined once, not per render) ────────────────────────────────

const fadeIn = new Keyframe({
  0:   { opacity: 0 },
  100: { opacity: 1, easing: Easing.out(Easing.quad) },
});

// ─── Splash content ───────────────────────────────────────────────────────────

function SplashContent() {
  const insets = useSafeAreaInsets();

  return (
    <View style={styles.content}>
      <StatusBar style="light" />
      <Animated.View entering={fadeIn.duration(700).delay(150)} style={StyleSheet.absoluteFill}>
        <Orbits rings={RINGS} dots={PLACES} color={StaticColors.white} />
      </Animated.View>
      <View style={styles.mark}>
        <SolidMark height={MARK_HEIGHT} color={StaticColors.white} />
      </View>
      <Animated.View entering={fadeIn.duration(600).delay(300)} style={styles.name}>
        <Text style={styles.wordmark} accessibilityRole="header">
          diasporum
        </Text>
      </Animated.View>
      <Animated.View
        entering={fadeIn.duration(600).delay(500)}
        style={[styles.line, { bottom: insets.bottom + 56 }]}>
        <Text style={styles.tagline}>Your people, wherever you are</Text>
      </Animated.View>
    </View>
  );
}

// ─── Overlay ──────────────────────────────────────────────────────────────────

export function AnimatedSplashOverlay() {
  const { authState } = useAuth();
  const { isLoading: sessionLoading } = useSession();

  const [nativeHidden, setNativeHidden] = useState(false);
  const [minElapsed, setMinElapsed]     = useState(false);
  const [visible, setVisible]           = useState(true);

  // Real boot state: resolved once auth restore finished AND — when signed
  // in — the session (profile, communities, access) has loaded or errored.
  const initDone =
    authState.status === 'unauthenticated' ||
    (authState.status === 'authenticated' && !sessionLoading);

  // The overlay fades out once the native splash is gone, the minimum brand
  // window has elapsed, and the real boot has resolved. Derived, not set in
  // an effect, so it flips on render.
  const animate = nativeHidden && minElapsed && initDone;

  useEffect(() => {
    const t = setTimeout(() => setMinElapsed(true), MIN_DISPLAY_MS);
    return () => clearTimeout(t);
  }, []);

  // The same view fades out in place. Swapping it for another would remount
  // the content and replay its entrance halfway through the exit.
  const opacity = useSharedValue(1);
  const fading = useAnimatedStyle(() => ({ opacity: opacity.get() }));

  useEffect(() => {
    if (!animate) return;
    opacity.set(
      withDelay(
        EXIT_DURATION * 0.2,
        withTiming(0, { duration: EXIT_DURATION * 0.8, easing: Easing.out(Easing.cubic) }),
      ),
    );
    const t = setTimeout(() => setVisible(false), EXIT_DURATION + 100);
    return () => clearTimeout(t);
  }, [animate, opacity]);

  if (!visible) return null;

  return (
    <Animated.View
      pointerEvents={animate ? 'none' : 'auto'}
      onLayout={() => {
        SplashScreen.hideAsync().finally(() => setNativeHidden(true));
      }}
      style={[styles.overlay, fading]}>
      <SplashContent />
    </Animated.View>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFill,
    zIndex: 1000,
  },
  content: {
    ...StyleSheet.absoluteFill,
    backgroundColor: BrandPalette.violet600,
    overflow: 'hidden',
  },
  mark: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  name: { position: 'absolute', top: '50%', left: 0, right: 0, marginTop: 66 },
  wordmark: {
    color: StaticColors.white,
    fontFamily: 'Inter_700Bold',
    fontSize: 32,
    lineHeight: 40,
    letterSpacing: -0.8,
    textAlign: 'center',
  },
  line: { position: 'absolute', left: 24, right: 24 },
  tagline: {
    color: StaticColors.white,
    fontFamily: 'Inter_400Regular',
    fontSize: 15,
    lineHeight: 22,
    textAlign: 'center',
    opacity: 0.85,
  },
});
