/** How text arrives over the globe and leaves again. */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Keyboard, type StyleProp, type ViewStyle } from 'react-native';
import { useFocusEffect } from 'expo-router';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';

export const EXIT_MS = 220;
const ENTER_GAP_MS = 20;

/** Fades and rises into place `delay` ms after it mounts. */
export function Rise({
  delay = 0,
  duration = 650,
  distance = 22,
  style,
  children,
}: {
  delay?: number;
  duration?: number;
  distance?: number;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
}) {
  const calm = useReducedMotion();
  const progress = useSharedValue(calm ? 1 : 0);

  useEffect(() => {
    if (calm) return;
    progress.set(withDelay(delay, withTiming(1, { duration, easing: Easing.bezier(0.2, 0.8, 0.2, 1) })));
    // Plays once, when it mounts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const animated = useAnimatedStyle(() => ({
    opacity: progress.get(),
    transform: [{ translateY: (1 - progress.get()) * distance }],
  }));
  return <Animated.View style={[style, animated]}>{children}</Animated.View>;
}

/** Fades and lifts away as `gone` goes from 0 to 1. */
export function useLeavingStyle(gone: SharedValue<number>) {
  return useAnimatedStyle(() => ({
    opacity: 1 - gone.get(),
    transform: [{ translateY: gone.get() * -14 }],
  }));
}

export function leaveTiming() {
  return withTiming(1, { duration: EXIT_MS, easing: Easing.bezier(0.25, 0.1, 0.25, 1) });
}

export interface GlobeTransition {
  /** Goes up each time the content comes in, so that it plays its entrance again. */
  readonly visit: number;
  readonly gone: SharedValue<number>;
  /** Clears the text off the globe, then runs `next` (a push, or a new step). */
  readonly leave: (next: () => void) => void;
  /** Brings the content in again after a `leave` that stayed on this screen. */
  readonly enter: () => void;
}

export function useGlobeTransition(): GlobeTransition {
  const calm = useReducedMotion();
  const gone = useSharedValue(0);
  const [visit, setVisit] = useState(0);
  const left = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const enter = useCallback(() => {
    left.current = false;
    gone.set(0);
    setVisit((v) => v + 1);
  }, [gone]);

  const leave = useCallback(
    (next: () => void) => {
      if (left.current) return;
      left.current = true;
      Keyboard.dismiss();
      if (calm) {
        next();
        return;
      }
      gone.set(leaveTiming());
      timer.current = setTimeout(next, EXIT_MS + ENTER_GAP_MS);
    },
    [calm, gone],
  );

  // Back on this screen after leaving it.
  useFocusEffect(
    useCallback(() => {
      if (left.current) enter();
    }, [enter]),
  );

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  return { visit, gone, leave, enter };
}
