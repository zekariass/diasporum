/**
 * Web platform variant of animated-icon.
 * AnimatedSplashOverlay is a no-op on web (no native splash).
 * AnimatedIcon renders the Diasporum D-mark in a purple rounded square.
 */

import { StyleSheet, View } from 'react-native';
import Animated, { Keyframe, Easing } from 'react-native-reanimated';
import Svg, {
  Circle,
  Defs,
  LinearGradient as SvgGradient,
  Path,
  Stop,
} from 'react-native-svg';

import classes from './animated-icon.module.css';
import { StaticColors, BrandPalette, whiteAlpha } from '@/constants/theme';

const DURATION = 400;

export function AnimatedSplashOverlay() {
  return null;
}

function DiasporumWebMark({ size = 52 }: { size?: number }) {
  const h = size * (34 / 30);
  return (
    <Svg width={size} height={h} viewBox="0 0 30 34">
      <Defs>
        <SvgGradient id="wm" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor={StaticColors.white} />
          <Stop offset="1" stopColor={BrandPalette.violet300} />
        </SvgGradient>
      </Defs>
      <Circle cx="7.5" cy="6" r="5" fill={whiteAlpha(0.92)} />
      <Path
        fillRule="evenodd"
        d="M2 13h11.5a10.5 10.5 0 0 1 0 21H2Z M8.5 19.5h5a4 4 0 0 1 0 8h-5Z"
        fill="url(#wm)"
      />
    </Svg>
  );
}

const bgKeyframe = new Keyframe({
  0:   { transform: [{ scale: 0.6 }], opacity: 0 },
  60:  { transform: [{ scale: 1.1 }], opacity: 1, easing: Easing.out(Easing.back(1.5)) },
  100: { transform: [{ scale: 1 }],  opacity: 1 },
});

const markKeyframe = new Keyframe({
  0:   { transform: [{ scale: 1.2 }], opacity: 0 },
  40:  { transform: [{ scale: 1.2 }], opacity: 0, easing: Easing.elastic(0.7) },
  100: { opacity: 1, transform: [{ scale: 1 }], easing: Easing.elastic(0.7) },
});

export function AnimatedIcon() {
  return (
    <View style={styles.iconContainer}>
      <Animated.View style={styles.background} entering={bgKeyframe.duration(DURATION)}>
        <div className={classes.diasporumIconBackground} />
      </Animated.View>

      <Animated.View style={styles.markContainer} entering={markKeyframe.duration(DURATION)}>
        <DiasporumWebMark size={52} />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  iconContainer: {
    justifyContent: 'center',
    alignItems: 'center',
    width: 128,
    height: 128,
  },
  markContainer: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  background: {
    width: 128,
    height: 128,
    position: 'absolute',
  },
});
