/**
 * One globe behind the whole navigator, so it travels from screen to screen
 * instead of being drawn again on each. It opens the app too: the launch logo
 * breaks apart into the world, which then moves to wherever the user is headed.
 *
 * Screens over the globe have clear backgrounds and say what they want to see
 * with `useGlobeScene`. Once no screen asks for it, the globe is taken down.
 */
import React, { createContext, use, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { GlobePalette } from '@/constants/colors';
import { useAuth } from '@/core/auth/auth-provider';
import { useSession } from '@/core/session/session-provider';
import { useTheme } from '@/hooks/use-theme';

import { GlobeCanvas } from './components/globe-canvas';
import { SplashText } from './components/splash-text';
import { EXIT_MS } from './components/motion';
import type { GlobeCommand } from './engine';
import { t } from '@/core/i18n';
import { useGlobeFrame } from './hooks/use-globe-frame';
import { cameraFor, isSmall, moveDuration, type GlobeScene, type SceneKind } from './scenes';

/** The splash plays in full on the way to the welcome screen. */
const SPLASH_MS = 5600;
/** Someone already signed in sees the world form and turn for a second. */
const SPLASH_SIGNED_IN_MS = 4200;
const SPLASH_CALM_MS = 1600;
/** If the globe cannot draw, the launch screen still has to go. */
const FIRST_FRAME_LIMIT_MS = 2000;
const REVEAL_MS = 320;
/** Between two forms: slower than the same globe making way for the keyboard. */
const NEXT_FORM_MS = 800;
/** Long enough for the next screen to cover the globe. */
const RELEASE_MS = 700;

interface GlobeStageValue {
  /** The splash is over: screens may bring their content in. */
  readonly ready: boolean;
  readonly show: (owner: object, scene: GlobeScene) => void;
  readonly keep: (owner: object) => void;
  readonly release: (owner: object) => void;
}

/** Without a stage (tests, previews) screens simply show their content. */
const GlobeStageContext = createContext<GlobeStageValue>({
  ready: true,
  show: () => {},
  keep: () => {},
  release: () => {},
});

export function useGlobeStage(): GlobeStageValue {
  return use(GlobeStageContext);
}

/**
 * The status bar mounted last wins, and the screens loading beneath the splash
 * mount theirs at any moment: mounting this one again keeps it on top.
 */
function SplashStatusBar() {
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setTurn((t) => t + 1), 200);
    return () => clearInterval(timer);
  }, []);
  return <StatusBar key={turn} style="light" />;
}

type Phase = 'launch' | 'splash' | 'leaving' | 'done';

export function GlobeStage({ children }: { children: React.ReactNode }) {
  const theme = useTheme();
  const frame = useGlobeFrame();
  const calm = useReducedMotion();
  const { authState } = useAuth();
  const { isLoading: sessionLoading } = useSession();

  const [phase, setPhase] = useState<Phase>('launch');
  const [held, setHeld] = useState(false);
  const [mounted, setMounted] = useState(true);
  const [running, setRunning] = useState(true);

  const command = useSharedValue<GlobeCommand | null>(null);
  const owner = useRef<object | null>(null);
  const scene = useRef<GlobeScene>({ kind: 'splash' });
  const sceneOf = useRef<object | null>(null);
  const sent = useRef<{ id: number; kind: SceneKind | null }>({ id: 0, kind: null });
  const releaseTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cover = useSharedValue(0);

  const ready = phase === 'done';
  const signedIn = authState.status === 'authenticated';
  const booted = authState.status === 'unauthenticated' || (signedIn && !sessionLoading);

  const send = useCallback(
    (next: GlobeScene, duration?: number) => {
      const { id, kind } = sent.current;
      sent.current = { id: id + 1, kind: next.kind };
      const countries = 'from' in next ? next : { from: null, home: null };
      command.set({
        id: id + 1,
        kind: next.kind,
        camera: cameraFor(next, frame),
        duration: duration ?? moveDuration(next, kind),
        corridor: next.kind === 'welcome' ? next.corridor : 0,
        from: countries.from,
        home: countries.home,
        calm,
      });
    },
    [calm, command, frame],
  );

  // A rotation or a resized window: same scene, new camera.
  const drawn = useRef(frame);
  useEffect(() => {
    const first = sent.current.id === 0;
    if (!first && drawn.current === frame) return;
    drawn.current = frame;
    send(first || !ready ? { kind: 'splash' } : scene.current, first ? undefined : 300);
  }, [frame, ready, send]);

  const claim = useCallback((by: object) => {
    owner.current = by;
    if (releaseTimer.current) clearTimeout(releaseTimer.current);
    setMounted(true);
    setRunning(true);
  }, []);

  const show = useCallback(
    (by: object, next: GlobeScene) => {
      claim(by);
      const nextForm = isSmall(next.kind) && scene.current.kind === next.kind && sceneOf.current !== by;
      scene.current = next;
      sceneOf.current = by;
      if (ready) send(next, nextForm ? NEXT_FORM_MS : undefined);
    },
    [claim, ready, send],
  );

  const release = useCallback(
    (by: object) => {
      if (owner.current !== by) return;
      owner.current = null;
      if (releaseTimer.current) clearTimeout(releaseTimer.current);
      // The splash needs the globe whichever screens come and go beneath it.
      if (ready) releaseTimer.current = setTimeout(() => setRunning(false), RELEASE_MS);
    },
    [ready],
  );

  useEffect(() => () => {
    if (releaseTimer.current) clearTimeout(releaseTimer.current);
  }, []);

  const start = useCallback(() => {
    void SplashScreen.hideAsync();
    setPhase((current) => (current === 'launch' ? 'splash' : current));
  }, []);

  useEffect(() => {
    if (phase !== 'launch') return;
    const timer = setTimeout(start, FIRST_FRAME_LIMIT_MS);
    return () => clearTimeout(timer);
  }, [phase, start]);

  // How long the splash holds depends on who is opening the app.
  const shortest = calm ? SPLASH_CALM_MS : signedIn ? SPLASH_SIGNED_IN_MS : SPLASH_MS;
  const splashStart = useRef(0);
  useEffect(() => {
    if (phase !== 'splash') return;
    if (splashStart.current === 0) splashStart.current = Date.now();
    const left = Math.max(0, splashStart.current + shortest - Date.now());
    const timer = setTimeout(() => setHeld(true), left);
    return () => clearTimeout(timer);
  }, [phase, shortest]);

  if (phase === 'splash' && held && booted) setPhase('leaving');

  useEffect(() => {
    if (phase !== 'leaving') return;
    const timer = setTimeout(() => setPhase('done'), calm ? 0 : EXIT_MS + 20);
    return () => clearTimeout(timer);
  }, [phase, calm]);

  // Over the globe the next screen brings itself in; anything else fades in.
  useEffect(() => {
    if (!ready) return;
    if (owner.current) {
      cover.set(1);
      return;
    }
    cover.set(withTiming(1, { duration: calm ? 0 : REVEAL_MS, easing: Easing.out(Easing.quad) }));
    releaseTimer.current = setTimeout(() => setRunning(false), RELEASE_MS);
  }, [ready, calm, cover]);

  // Nothing over the globe any more and signed in: the user is inside the app.
  if (ready && signedIn && !running && mounted) setMounted(false);

  const reveal = useAnimatedStyle(() => ({ opacity: cover.get() }));
  const value = useMemo(() => ({ ready, show, keep: claim, release }), [ready, show, claim, release]);

  return (
    <GlobeStageContext value={value}>
      <View style={[styles.fill, { backgroundColor: mounted ? GlobePalette.ground : theme.canvas }]}>
        {mounted ? (
          <View
            style={StyleSheet.absoluteFill}
            pointerEvents="none"
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants">
            <GlobeCanvas command={command} frame={frame} running={running} onFirstFrame={start} />
          </View>
        ) : null}
        <Animated.View
          style={[styles.fill, reveal]}
          pointerEvents={ready ? 'auto' : 'none'}
          accessibilityElementsHidden={!ready}
          importantForAccessibility={ready ? 'auto' : 'no-hide-descendants'}>
          {children}
        </Animated.View>
        {phase === 'splash' || phase === 'leaving' ? (
          <SplashText
            leaving={phase === 'leaving'}
            status={
              held && !booted
                ? authState.status === 'loading' ? t('auth.checkingSession') : t('auth.loadingProfile')
                : null
            }
          />
        ) : null}
        {ready ? null : <SplashStatusBar />}
      </View>
    </GlobeStageContext>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
