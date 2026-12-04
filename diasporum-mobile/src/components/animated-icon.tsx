/**
 * Diasporum branded splash overlay.
 *
 * Shown the moment the JS bundle mounts (the native launch screen is still
 * visible until onLayout fires). Composition: brand lockup over a soft
 * lavender wash, a community hero photograph, then a deep-purple curved
 * feature section — the same brand language as the bootstrap screen that
 * sits underneath it.
 *
 * The overlay stays up for a short minimum window so the composition
 * registers, then fades out once the real boot (token restore + session
 * load) has resolved — so a fast launch goes straight to the destination
 * and a slow launch reveals the bootstrap progress screen already mounted
 * beneath.
 */

import * as SplashScreen from 'expo-splash-screen';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import {
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import Animated, { Easing, Keyframe } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, {
  Circle,
  Defs,
  LinearGradient as SvgGradient,
  Path,
  Stop,
} from 'react-native-svg';
import { scheduleOnRN } from 'react-native-worklets';

import { useAuth } from '@/core/auth/auth-provider';
import { useSession } from '@/core/session/session-provider';
import { BrandPalette, StaticColors, whiteAlpha } from '@/constants/theme';

const HERO = require('@/assets/images/backgrounds/01_welcome_diaspora.png');

const MIN_DISPLAY_MS = 1800;
const EXIT_DURATION = 550;

// ─── Brand mark ──────────────────────────────────────────────────────────────
// The "D" figure (head circle + D body) in Diasporum purple — same path as
// features/authentication/components/brand-logo.tsx, hard-coded to brand
// purple because this overlay is intentionally theme-independent.

export function SplashMark({ size = 40 }: { size?: number }) {
  const h = size * (34 / 30);
  return (
    <Svg width={size} height={h} viewBox="0 0 30 34" accessibilityElementsHidden>
      <Defs>
        <SvgGradient id="splashMarkBody" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor={BrandPalette.violet400} />
          <Stop offset="1" stopColor={BrandPalette.violet800} />
        </SvgGradient>
      </Defs>
      <Circle cx="7.5" cy="6" r="5" fill={BrandPalette.violet500} />
      <Path
        fillRule="evenodd"
        d="M2 13h11.5a10.5 10.5 0 0 1 0 21H2Z M8.5 19.5h5a4 4 0 0 1 0 8h-5Z"
        fill="url(#splashMarkBody)"
      />
    </Svg>
  );
}

// ─── Feature row ──────────────────────────────────────────────────────────────

const FEATURES: readonly {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  label: string;
}[] = [
  { icon: 'people-outline',          label: 'Community'   },
  { icon: 'calendar-outline',        label: 'Events'      },
  { icon: 'bag-handle-outline',      label: 'Marketplace' },
  { icon: 'briefcase-outline',       label: 'Jobs'        },
  { icon: 'heart-circle-outline',    label: 'Connections' },
];

// ─── Entrance keyframes (defined once, not per render) ───────────────────────

const brandEnter = new Keyframe({
  0:   { opacity: 0, transform: [{ translateY: -10 }] },
  100: { opacity: 1, transform: [{ translateY: 0 }], easing: Easing.out(Easing.quad) },
});

const heroEnter = new Keyframe({
  0:   { opacity: 0, transform: [{ scale: 0.97 }] },
  100: { opacity: 1, transform: [{ scale: 1 }], easing: Easing.out(Easing.quad) },
});

const purpleEnter = new Keyframe({
  0:   { opacity: 0 },
  100: { opacity: 1, easing: Easing.out(Easing.quad) },
});

/** Fade the overlay out to reveal whatever has mounted beneath it. */
const exitKeyframe = new Keyframe({
  0:   { opacity: 1 },
  20:  { opacity: 1 },
  100: { opacity: 0, easing: Easing.out(Easing.cubic) },
});

// ─── Splash content ───────────────────────────────────────────────────────────

function SplashContent({ brandH, purpleH }: { brandH: number; purpleH: number }) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();

  return (
    <LinearGradient
      colors={[BrandPalette.violet50, BrandPalette.violet25]}
      locations={[0, 0.9]}
      style={StyleSheet.absoluteFill}>
      {/* A · brand identity */}
      <Animated.View
        entering={brandEnter.duration(600).delay(120)}
        style={[
          styles.brandSection,
          { height: brandH, paddingTop: insets.top + 8 },
        ]}>
        <SplashMark size={40} />
        <Text style={styles.wordmark} accessibilityRole="header">
          diasporum
        </Text>
        <Text style={styles.tagline}>Connect · Support · Grow Together</Text>
      </Animated.View>

      {/* B · hero photograph, full width, blended into purple below */}
      <Animated.View entering={heroEnter.duration(700).delay(300)} style={styles.hero}>
        <Image
          source={HERO}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          contentPosition={{ top: '55%', left: '50%' }}
          accessibilityLabel="Friends from the diaspora smiling together"
        />
        {/* Curved cap: arches the purple section up into the photo */}
        <View style={styles.archWrap} pointerEvents="none">
          <Svg width={width} height={56} viewBox="0 0 400 56" preserveAspectRatio="none">
            <Path d="M0 56 L0 38 C 70 18, 160 6, 200 6 C 240 6, 330 18, 400 38 L400 56 Z" fill={BrandPalette.violet900} />
          </Svg>
        </View>
      </Animated.View>

      {/* C · purple feature + message section */}
      <Animated.View
        entering={purpleEnter.duration(600).delay(500)}
        style={[
          styles.purpleSection,
          { height: purpleH, paddingBottom: insets.bottom + 14 },
        ]}>
        <LinearGradient
          colors={[BrandPalette.violet900, BrandPalette.violetDeep]}
          locations={[0, 1]}
          style={StyleSheet.absoluteFill}
        />
        <View style={styles.featuresRow}>
          {FEATURES.map((f) => (
            <View key={f.label} style={styles.featureItem}>
              <Ionicons name={f.icon} size={22} color={StaticColors.white} />
              <Text style={styles.featureLabel} numberOfLines={1} adjustsFontSizeToFit>
                {f.label}
              </Text>
            </View>
          ))}
        </View>
        <Text style={styles.promise}>Your community. Your people. Your world.</Text>
      </Animated.View>
    </LinearGradient>
  );
}

// ─── Overlay ──────────────────────────────────────────────────────────────────

export function AnimatedSplashOverlay() {
  const { height } = useWindowDimensions();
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

  useEffect(() => {
    if (!animate) return;
    const t = setTimeout(() => setVisible(false), EXIT_DURATION + 300);
    return () => clearTimeout(t);
  }, [animate]);

  if (!visible) return null;

  const brandH  = height * 0.19;
  const purpleH = height * 0.34;
  const content = <SplashContent brandH={brandH} purpleH={purpleH} />;

  return animate ? (
    // entering fires on mount — used intentionally as the EXIT animation.
    <Animated.View
      entering={exitKeyframe.duration(EXIT_DURATION).withCallback((finished) => {
        'worklet';
        if (finished) scheduleOnRN(setVisible, false);
      })}
      style={styles.overlay}>
      {content}
    </Animated.View>
  ) : (
    <View
      onLayout={() => {
        SplashScreen.hideAsync().finally(() => setNativeHidden(true));
      }}
      style={styles.overlay}>
      {content}
    </View>
  );
}

// ─── AnimatedIcon (app-icon context) ─────────────────────────────────────────

const iconBgKeyframe = new Keyframe({
  0:   { transform: [{ scale: 0.6 }], opacity: 0 },
  60:  { transform: [{ scale: 1.08 }], opacity: 1, easing: Easing.out(Easing.back(1.5)) },
  100: { transform: [{ scale: 1 }], opacity: 1 },
});

const iconMarkKeyframe = new Keyframe({
  0:   { transform: [{ scale: 1.2 }], opacity: 0 },
  40:  { transform: [{ scale: 1.2 }], opacity: 0, easing: Easing.elastic(0.7) },
  100: { opacity: 1, transform: [{ scale: 1 }], easing: Easing.elastic(0.7) },
});

export function AnimatedIcon() {
  const h = 52 * (34 / 30);
  return (
    <View style={styles.iconContainer}>
      <Animated.View entering={iconBgKeyframe.duration(600)} style={styles.iconBg}>
        <LinearGradient
          colors={[BrandPalette.violet600, BrandPalette.violet800]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={[StyleSheet.absoluteFill, { borderRadius: 32 }]}
        />
      </Animated.View>
      <Animated.View entering={iconMarkKeyframe.duration(600)} style={styles.iconMark}>
        <Svg width={52} height={h} viewBox="0 0 30 34">
          <Defs>
            <SvgGradient id="iconMarkBody" x1="0" y1="0" x2="1" y2="1">
              <Stop offset="0" stopColor={StaticColors.white} />
              <Stop offset="1" stopColor={BrandPalette.violet300} />
            </SvgGradient>
          </Defs>
          <Circle cx="7.5" cy="6" r="5" fill={whiteAlpha(0.92)} />
          <Path
            fillRule="evenodd"
            d="M2 13h11.5a10.5 10.5 0 0 1 0 21H2Z M8.5 19.5h5a4 4 0 0 1 0 8h-5Z"
            fill="url(#iconMarkBody)"
          />
        </Svg>
      </Animated.View>
    </View>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFill,
    zIndex: 1000,
  },
  brandSection: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  wordmark: {
    color: BrandPalette.violet950,
    fontFamily: 'Inter_700Bold',
    fontSize: 30,
    lineHeight: 36,
    letterSpacing: -0.8,
  },
  tagline: {
    color: BrandPalette.violet800,
    fontFamily: 'Inter_500Medium',
    fontSize: 13,
    lineHeight: 18,
    letterSpacing: 0.4,
    marginTop: 2,
  },
  hero: {
    flex: 1,
    overflow: 'hidden',
  },
  archWrap: {
    position: 'absolute',
    bottom: -1,
    left: 0,
    right: 0,
    height: 56,
  },
  purpleSection: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 24,
    overflow: 'hidden',
  },
  featuresRow: {
    flexDirection: 'row',
    alignSelf: 'stretch',
    paddingHorizontal: 16,
  },
  featureItem: {
    flex: 1,
    alignItems: 'center',
    gap: 7,
  },
  featureLabel: {
    color: BrandPalette.violet100,
    fontFamily: 'Inter_500Medium',
    fontSize: 11.5,
    lineHeight: 14,
  },
  promise: {
    color: StaticColors.white,
    fontFamily: 'Inter_600SemiBold',
    fontSize: 16,
    lineHeight: 22,
    letterSpacing: 0.1,
    textAlign: 'center',
    paddingHorizontal: 24,
  },
  iconContainer: {
    justifyContent: 'center',
    alignItems: 'center',
    width: 128,
    height: 128,
  },
  iconBg: {
    width: 128,
    height: 128,
    borderRadius: 32,
    position: 'absolute',
    overflow: 'hidden',
  },
  iconMark: {
    justifyContent: 'center',
    alignItems: 'center',
  },
});
