/**
 * BootstrapScreen — calm, minimal loading state shown while the app boots:
 * restoring credentials, then loading the session (profile, communities,
 * entitlements). It sits directly beneath the branded splash overlay, so
 * when the splash fades out this is already mounted and the transition is
 * seamless.
 *
 * Presentation is fully driven by props — the three progress rows reflect
 * real initialization stages passed in from the route layer; nothing is
 * simulated here.
 */

import React, { useEffect } from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import Animated, {
  Easing,
  Keyframe,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, {
  Circle,
  Defs,
  LinearGradient as SvgGradient,
  Path,
  Stop,
} from 'react-native-svg';
import { useTheme } from '@/hooks/use-theme';
import { useThemedStyles } from '@/hooks/use-themed-styles';
import { StaticColors, whiteAlpha, BrandPalette, type ThemeTokens } from '@/constants/theme';

// ─── Types ────────────────────────────────────────────────────────────────────

export type BootstrapStepStatus = 'pending' | 'active' | 'completed' | 'error';

export interface BootstrapStep {
  id: string;
  label: string;
  icon: React.ComponentProps<typeof Ionicons>['name'];
  status: BootstrapStepStatus;
}

// ─── Dotted world map ─────────────────────────────────────────────────────────
// Simplified equirectangular dot grid (viewBox 400x200, ~2 px dots) with
// purple markers on major diaspora corridors joined by arc paths.
// Dots are grouped per continent row so the file stays scannable.

type Pt = readonly [number, number];

const DOT = 1.9;

const NORTH_AMERICA: Pt[] = [
  // Alaska / northern Canada
  [28, 38], [44, 38], [60, 38], [76, 38],
  // Canada
  [28, 48], [44, 48], [60, 48], [76, 48], [92, 48], [108, 48], [124, 48],
  // Central Canada / Great Lakes
  [44, 58], [60, 58], [76, 58], [92, 58], [108, 58], [124, 58],
  // USA
  [44, 68], [60, 68], [76, 68], [92, 68], [108, 68],
  // Mexico / Central America
  [52, 78], [68, 78], [84, 78],
  [60, 88], [76, 88],
  [72, 98],
  // Caribbean
  [92, 94], [108, 96], [120, 98],
];

const SOUTH_AMERICA: Pt[] = [
  [92, 118], [108, 118], [124, 118],
  [84, 128], [100, 128], [116, 128], [132, 128],
  [92, 138], [108, 138], [124, 138],
  [84, 148], [100, 148], [116, 148],
  [84, 158], [100, 158],
  [84, 168], [100, 168],
  [84, 178], [100, 178],
];

const EUROPE: Pt[] = [
  [160, 38], [176, 38],
  [152, 48], [168, 48], [184, 48], [200, 48],
  [152, 58], [168, 58], [184, 58], [200, 58],
  [168, 68], [184, 68], [200, 68],
  [168, 78], [184, 78],
];

const AFRICA: Pt[] = [
  [152, 96], [168, 96], [184, 96], [200, 96], [216, 96], [232, 96],
  [160, 106], [176, 106], [192, 106], [208, 106], [224, 106], [240, 106],
  [160, 116], [176, 116], [192, 116], [208, 116], [224, 116], [240, 116],
  [168, 126], [184, 126], [200, 126], [216, 126],
  [168, 136], [184, 136], [200, 136], [216, 136],
  [184, 146], [200, 146], [216, 146],
  [184, 156], [200, 156], [216, 156],
  [192, 166], [208, 166],
  [236, 168], // Madagascar
];

const ASIA: Pt[] = [
  [216, 44], [248, 44], [280, 44], [312, 44], [344, 44],
  [212, 54], [244, 54], [276, 54], [308, 54], [340, 54],
  [220, 64], [252, 64], [284, 64], [316, 64],
  [228, 74], [260, 74], [292, 74], [324, 74],
  [236, 84], [268, 84], [300, 84],
  [244, 94], [276, 94], [308, 94],
  [252, 104], [284, 104],
  [260, 114], [292, 114],
  [300, 124],
];

const AUSTRALIA: Pt[] = [
  [316, 146], [332, 146], [348, 146],
  [308, 156], [324, 156], [340, 156], [356, 156],
  [316, 166], [332, 166], [348, 166],
  [332, 176], [348, 176],
];

const ALL_DOTS: Pt[] = [
  ...NORTH_AMERICA,
  ...SOUTH_AMERICA,
  ...EUROPE,
  ...AFRICA,
  ...ASIA,
  ...AUSTRALIA,
];

const MARKERS: Pt[] = [
  [95, 68],   // New York
  [82, 48],   // Toronto
  [175, 48],  // London
  [205, 105], // Lagos
  [242, 105], // Addis Ababa
  [259, 81],  // Dubai
  [361, 160], // Melbourne
];

const CONNECTIONS: string[] = [
  'M175 48 Q135 32 95 68',   // London → New York
  'M95 68 Q88 44 82 48',     // New York → Toronto
  'M175 48 Q190 80 205 105', // London → Lagos
  'M205 105 Q223 95 242 105',// Lagos → Addis Ababa
  'M242 105 Q254 84 259 81', // Addis Ababa → Dubai
  'M259 81 Q310 118 361 160',// Dubai → Melbourne
];

// ─── Connection marker (pulsing) ─────────────────────────────────────────────
// The pulse ring is a plain Animated.View positioned over the Svg — SVG
// children don't take animated styles directly, and the ring is decorative
// anyway (hidden from a11y).

function PulseRing({ cx, cy, width, height, delay = 0 }: {
  cx: number; cy: number; width: number; height: number; delay?: number;
}) {
  const styles = useThemedStyles(createStyles);
  const progress = useSharedValue(0);
  const sx = width / 400;
  const sy = height / 200;
  const r = 9 * sx;

  useEffect(() => {
    progress.value = withDelay(
      delay,
      withRepeat(withTiming(1, { duration: 2400, easing: Easing.out(Easing.quad) }), -1),
    );
  }, [delay, progress]);

  const style = useAnimatedStyle(() => ({
    opacity: 0.35 * (1 - progress.value),
    transform: [{ scale: 0.6 + progress.value * 1.3 }],
  }));

  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.pulseRing,
        { width: r * 2, height: r * 2, borderRadius: r, left: cx * sx - r, top: cy * sy - r },
        style,
      ]}
    />
  );
}

function DottedWorldMap({ width, height }: { width: number; height: number }) {
  const theme = useTheme();
  return (
    <View
      style={{ width, height }}
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants">
      <Svg width={width} height={height} viewBox="0 0 400 200">
        {ALL_DOTS.map(([x, y], i) => (
          <Circle key={i} cx={x} cy={y} r={DOT} fill={theme.primaryLight} />
        ))}
        {CONNECTIONS.map((d, i) => (
          <Path
            key={i}
            d={d}
            fill="none"
            stroke={theme.brand}
            strokeWidth={1.4}
            strokeLinecap="round"
            strokeDasharray="1 5"
            opacity={0.55}
          />
        ))}
        {MARKERS.map(([x, y], i) => (
          <Circle key={i} cx={x} cy={y} r={3.2} fill={theme.brand} stroke={StaticColors.white} strokeWidth={1.2} />
        ))}
      </Svg>
      {MARKERS.map(([x, y], i) => (
        <PulseRing
          key={i}
          cx={x}
          cy={y}
          width={width}
          height={height}
          delay={i * 400}
        />
      ))}
    </View>
  );
}

// ─── Brand icon ───────────────────────────────────────────────────────────────

function BootstrapIcon() {
  const theme = useTheme();
  const styles = useThemedStyles(createStyles);
  return (
    <View style={styles.iconShadow}>
      <LinearGradient
        colors={[theme.brand, theme.textOnBrandSubtle]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={styles.iconBadge}>
        <Svg width={38} height={38 * (34 / 30)} viewBox="0 0 30 34" accessibilityElementsHidden>
          <Defs>
            <SvgGradient id="bootMarkBody" x1="0" y1="0" x2="1" y2="1">
              <Stop offset="0" stopColor={StaticColors.white} />
              <Stop offset="1" stopColor={theme.primaryLight} />
            </SvgGradient>
          </Defs>
          <Circle cx="7.5" cy="6" r="5" fill={whiteAlpha(0.95)} />
          <Path
            fillRule="evenodd"
            d="M2 13h11.5a10.5 10.5 0 0 1 0 21H2Z M8.5 19.5h5a4 4 0 0 1 0 8h-5Z"
            fill="url(#bootMarkBody)"
          />
        </Svg>
      </LinearGradient>
    </View>
  );
}

// ─── Progress row ─────────────────────────────────────────────────────────────

function StepIndicator({ status, label }: { status: BootstrapStepStatus; label: string }) {
  const theme = useTheme();
  const styles = useThemedStyles(createStyles);
  switch (status) {
    case 'completed':
      return (
        <View
          style={styles.statusDone}
          accessibilityLabel={`${label}: done`}>
          <Ionicons name="checkmark" size={12} color={StaticColors.white} />
        </View>
      );
    case 'active':
      return (
        <ActivityIndicator
          size="small"
          color={theme.brand}
          accessibilityLabel={`${label}: in progress`}
        />
      );
    case 'error':
      return (
        <View
          style={styles.statusError}
          accessibilityLabel={`${label}: failed`}>
          <Ionicons name="alert" size={11} color={StaticColors.white} />
        </View>
      );
    default:
      return (
        <View
          style={styles.statusPending}
          accessibilityLabel={`${label}: pending`}
        />
      );
  }
}

function BootstrapProgressItem({ step, isLast }: { step: BootstrapStep; isLast: boolean }) {
  const theme = useTheme();
  const styles = useThemedStyles(createStyles);
  const dimmed = step.status === 'pending';
  return (
    <View
      style={[styles.stepRow, !isLast && styles.stepDivider]}
      accessible
      accessibilityLabel={step.label}>
      <View style={[styles.stepIconBox, dimmed && styles.stepIconBoxPending]}>
        <Ionicons
          name={step.icon}
          size={17}
          color={dimmed ? theme.textMuted : theme.brand}
        />
      </View>
      <Text style={[styles.stepLabel, dimmed && styles.stepLabelPending]}>
        {step.label}
      </Text>
      <StepIndicator status={step.status} label={step.label} />
    </View>
  );
}

// ─── Bottom waves ─────────────────────────────────────────────────────────────

function BottomWaves({ width }: { width: number }) {
  const theme = useTheme();
  const styles = useThemedStyles(createStyles);
  return (
    <View style={[styles.wavesWrap, { height: 96 }]} pointerEvents="none" accessibilityElementsHidden>
      <Svg style={StyleSheet.absoluteFill} width={width} height={96} viewBox="0 0 400 96" preserveAspectRatio="none">
        <Path d="M0 44 C 60 24, 140 64, 210 52 C 280 40, 340 60, 400 46 L400 96 L0 96 Z" fill={theme.brandSubtle} />
        <Path d="M0 64 C 70 46, 150 78, 230 66 C 300 56, 350 72, 400 60 L400 96 L0 96 Z" fill={theme.borderDefault} />
        <Path d="M0 80 C 80 66, 170 88, 250 78 C 320 70, 360 82, 400 74 L400 96 L0 96 Z" fill={theme.primaryLight} />
      </Svg>
    </View>
  );
}

// ─── Entrance keyframes ───────────────────────────────────────────────────────

const mapEnter = new Keyframe({
  0:   { opacity: 0 },
  100: { opacity: 1, easing: Easing.out(Easing.quad) },
});

const riseEnter = new Keyframe({
  0:   { opacity: 0, transform: [{ translateY: 10 }] },
  100: { opacity: 1, transform: [{ translateY: 0 }], easing: Easing.out(Easing.quad) },
});

// ─── Screen ───────────────────────────────────────────────────────────────────

export function BootstrapScreen({ steps }: { steps: BootstrapStep[] }) {
  const theme = useTheme();
  const styles = useThemedStyles(createStyles);
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const mapW = Math.min(width - 48, 340);
  const mapH = mapW / 2;

  return (
    <LinearGradient colors={[theme.canvas, theme.surface]} style={styles.root}>
      <View
        style={[
          styles.content,
          { paddingTop: insets.top + 12, paddingBottom: insets.bottom },
        ]}>
        {/* A · dotted world map with diaspora connection arcs */}
        <Animated.View entering={mapEnter.duration(900).delay(100)} style={{ maxHeight: height * 0.3 }}>
          <DottedWorldMap width={mapW} height={mapH} />
        </Animated.View>

        {/* B · brand */}
        <Animated.View entering={riseEnter.duration(500).delay(250)} style={styles.brand}>
          <BootstrapIcon />
          <Text style={styles.brandName}>Diasporum</Text>
          <Text style={styles.brandSub}>Connecting our people worldwide</Text>
        </Animated.View>

        {/* C · real initialization progress */}
        <Animated.View
          entering={riseEnter.duration(500).delay(400)}
          style={styles.panel}
          accessibilityRole="progressbar">
          {steps.map((step, i) => (
            <BootstrapProgressItem key={step.id} step={step} isLast={i === steps.length - 1} />
          ))}
        </Animated.View>

        <View style={styles.spacer} />
        <BottomWaves width={width} />
      </View>
    </LinearGradient>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const createStyles = (theme: ThemeTokens) => StyleSheet.create({
  root: { flex: 1 },
  content: { flex: 1, alignItems: 'center' },
  brand: {
    alignItems: 'center',
    marginTop: 20,
    gap: 4,
  },
  iconShadow: {
    borderRadius: 20,
    marginBottom: 8,
    shadowColor: theme.textOnBrandSubtle,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.28,
    shadowRadius: 12,
    elevation: 8,
  },
  iconBadge: {
    width: 68,
    height: 68,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandName: {
    color: theme.text,
    fontFamily: 'Inter_700Bold',
    fontSize: 26,
    lineHeight: 32,
    letterSpacing: -0.5,
  },
  brandSub: {
    color: theme.textMuted,
    fontFamily: 'Inter_400Regular',
    fontSize: 13.5,
    lineHeight: 18,
  },
  panel: {
    alignSelf: 'stretch',
    marginTop: 24,
    marginHorizontal: 24,
    backgroundColor: theme.surfaceRaised,
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.borderDefault,
    paddingHorizontal: 14,
    paddingVertical: 6,
    shadowColor: BrandPalette.violet900,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.07,
    shadowRadius: 14,
    elevation: 3,
  },
  stepRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 11,
  },
  stepDivider: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: theme.borderSubtle,
  },
  stepIconBox: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: theme.brandSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepIconBoxPending: {
    backgroundColor: theme.selected,
  },
  stepLabel: {
    flex: 1,
    color: theme.text,
    fontFamily: 'Inter_500Medium',
    fontSize: 14,
    lineHeight: 18,
  },
  stepLabelPending: {
    color: theme.textMuted,
  },
  statusDone: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: theme.success,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusError: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: theme.danger,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusPending: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: theme.borderDefault,
  },
  spacer: { flex: 1 },
  wavesWrap: { alignSelf: 'stretch' },
  pulseRing: {
    position: 'absolute',
    borderWidth: 1.5,
    borderColor: theme.brand,
  },
});
