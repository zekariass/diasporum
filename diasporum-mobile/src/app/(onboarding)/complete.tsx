/**
 * Onboarding completion — "You're in!".
 * Creates the home community membership via POST /me/onboarding/complete
 * (idempotent, backend-authoritative) on mount. Once the server has confirmed
 * it, the globe turns back into the logo and hands off to the main app or to
 * Edit profile for optional personalisation.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';

import { GlobePalette } from '@/constants/colors';
import { ApiError } from '@/core/api/api-error';
import { useSession } from '@/core/session/session-provider';
import { createCommunityApi } from '@/features/communities/services/community-api';
import type { OnboardingCompleteResponse } from '@/features/communities/types/community-types';
import { GlobeButton, globeTextStyles } from '@/features/globe/components/globe-controls';
import { GlobeBlock, GlobeScreen } from '@/features/globe/components/globe-screen';
import { GlobeText } from '@/features/globe/components/globe-text';
import { Rise, useGlobeTransition } from '@/features/globe/components/motion';
import { useGlobeFrame } from '@/features/globe/hooks/use-globe-frame';
import { communityLayout, joinedLayout } from '@/features/globe/layout';
import { countryPoint, type GlobeScene } from '@/features/globe/scenes';

export default function CompleteScreen() {
  const router = useRouter();
  const { apiClient, refresh } = useSession();
  const { from, to, also } = useLocalSearchParams<{ from?: string; to?: string; also?: string }>();
  const frame = useGlobeFrame();
  const { textTop, bottom } = joinedLayout(frame);
  const transition = useGlobeTransition();

  const [result, setResult] = useState<OnboardingCompleteResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [leaving, setLeaving] = useState<'home' | 'profile' | null>(null);
  const started = useRef(false);

  const join = useCallback(async () => {
    setError(null);
    try {
      const api = createCommunityApi(apiClient);
      const completed = await api.completeOnboarding();
      // Optional extras: one that fails can still be joined later from Communities.
      await Promise.all(
        (also ? also.split(',') : []).map((id) => Promise.resolve(api.join(id)).catch(() => {})),
      );
      setResult(completed);
    } catch (err) {
      setError(
        ApiError.isApiError(err) && err.httpStatus === 404
          ? 'This community is not available right now. Please contact support.'
          : ApiError.isApiError(err) ? err.userMessage : 'Something went wrong. Please try again.',
      );
    }
  }, [apiClient, also]);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void join();
  }, [join]);

  async function leave(next: 'home' | 'profile') {
    setLeaving(next);
    try {
      // Refresh so the app lands on the home community.
      await refresh();
    } finally {
      router.replace((next === 'home' ? '/(app)/(tabs)' : '/(app)/profile/edit') as never);
    }
  }

  const joined = result !== null;
  const scene = useMemo<GlobeScene>(
    () => ({ kind: joined ? 'joined' : 'community', from: countryPoint(from), home: countryPoint(to) }),
    [joined, from, to],
  );

  let body: React.ReactNode;
  if (result) {
    body = (
      <>
        <GlobeBlock top={textTop}>
          <Rise delay={1300}>
            <GlobeText style={styles.title} accessibilityRole="header">You’re in!</GlobeText>
          </Rise>
          <Rise delay={1450}>
            <GlobeText style={styles.line}>Welcome to {result.community.name}.</GlobeText>
          </Rise>
        </GlobeBlock>
        <GlobeBlock bottom={bottom}>
          <Rise delay={1600} style={styles.actions}>
            <GlobeButton
              label="Explore my community"
              onPress={() => void leave('home')}
              loading={leaving === 'home'}
              disabled={leaving !== null}
            />
            <GlobeButton
              label="Add a photo and bio"
              variant="plain"
              onPress={() => void leave('profile')}
              loading={leaving === 'profile'}
              disabled={leaving !== null}
            />
          </Rise>
        </GlobeBlock>
      </>
    );
  } else if (error) {
    body = (
      <>
        <GlobeBlock top={communityLayout(frame).contentTop}>
          <Rise>
            <GlobeText style={[globeTextStyles.title, globeTextStyles.centred]} accessibilityRole="header">
              We couldn’t join you just yet
            </GlobeText>
            <GlobeText style={styles.line} accessibilityRole="alert">{error}</GlobeText>
          </Rise>
        </GlobeBlock>
        <GlobeBlock bottom={bottom}>
          <Rise delay={100} style={styles.actions}>
            <GlobeButton label="Try again" onPress={() => void join()} />
            <GlobeButton
              label="Back to my community"
              variant="plain"
              onPress={() =>
                router.canGoBack() ? router.back() : router.replace('/(onboarding)/community-preview' as never)}
            />
          </Rise>
        </GlobeBlock>
      </>
    );
  } else {
    body = (
      <GlobeBlock top={communityLayout(frame).contentTop}>
        <Rise delay={500}>
          <View accessible accessibilityRole="progressbar" accessibilityLabel="Setting up your community…">
            <GlobeText style={styles.line}>Setting up your community…</GlobeText>
          </View>
        </Rise>
      </GlobeBlock>
    );
  }

  return (
    <GlobeScreen scene={scene} transition={transition}>
      {body}
    </GlobeScreen>
  );
}

const styles = StyleSheet.create({
  title: {
    // iOS sets large type a little high in a tight line.
    top: Platform.OS === 'ios' ? 2 : 0,
    fontSize: 46,
    lineHeight: 52,
    fontWeight: '700',
    letterSpacing: -1.6,
    textAlign: 'center',
  },
  line: { marginTop: 8, fontSize: 18, lineHeight: 26, textAlign: 'center', color: GlobePalette.softText },
  actions: { gap: 8 },
});
