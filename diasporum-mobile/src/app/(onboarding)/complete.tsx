/**
 * Onboarding completion — "You're in the right place".
 * Creates the home community membership via POST /me/onboarding/complete
 * (idempotent, backend-authoritative) on mount, then celebrates the join and
 * hands off to the main app or to Edit profile for optional personalisation.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';

import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';
import { PrimaryButton } from '@/shared/components/primary-button';
import { WaveEdge } from '@/shared/components/wave-edge';
import { authStyles } from '@/features/authentication/components/auth-screen';
import { StatusIllustration } from '@/features/authentication/components/status-illustration';
import { communityArtwork } from '@/features/onboarding/utils/community-artwork';
import { createCommunityApi } from '@/features/communities/services/community-api';
import type { OnboardingCompleteResponse } from '@/features/communities/types/community-types';
import { useSession } from '@/core/session/session-provider';
import { ApiError } from '@/core/api/api-error';
import { Spacing } from '@/shared/theme/spacing';

export default function CompleteScreen() {
  const router = useRouter();
  const theme = useTheme();
  const { height } = useWindowDimensions();
  const { apiClient, refresh } = useSession();
  const { dest, also } = useLocalSearchParams<{ dest?: string; also?: string }>();

  const [result, setResult] = useState<OnboardingCompleteResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [leaving, setLeaving] = useState<'home' | 'profile' | null>(null);
  const started = useRef(false);

  const join = useCallback(async () => {
    setLoading(true);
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
    } finally {
      setLoading(false);
    }
  }, [apiClient, also]);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void join();
  }, [join]);

  async function leave(to: 'home' | 'profile') {
    setLeaving(to);
    try {
      // Refresh so the app lands on the home community.
      await refresh();
    } finally {
      router.replace((to === 'home' ? '/(app)/(tabs)' : '/(app)/profile/edit') as never);
    }
  }

  if (loading) {
    return (
      <View style={[styles.root, styles.center, { backgroundColor: theme.background }]}>
        <ActivityIndicator size="large" color={theme.primary} />
        <ThemedText themeColor="textSecondary">Setting up your community…</ThemedText>
      </View>
    );
  }

  if (error || !result) {
    return (
      <SafeAreaView style={[styles.root, { backgroundColor: theme.background }]}>
        <View style={[styles.center, styles.pad]}>
          <StatusIllustration icon="cloud-offline-outline" tone="error" />
          <ThemedText style={styles.errorTitle}>We couldn&apos;t join you just yet</ThemedText>
          <ThemedText style={styles.body} themeColor="textSecondary">
            {error ?? 'Something went wrong. Please try again.'}
          </ThemedText>
          <PrimaryButton label="Try again" onPress={() => void join()} style={authStyles.cta} />
          <PrimaryButton
            label="Back to my community"
            variant="ghost"
            onPress={() =>
              router.canGoBack() ? router.back() : router.replace('/(onboarding)/community-preview' as never)}
            style={authStyles.cta}
          />
        </View>
      </SafeAreaView>
    );
  }

  const heroHeight = Math.min(Math.max(height * 0.4, 240), 380);

  return (
    <View style={[styles.root, { backgroundColor: theme.background }]}>
      <StatusBar style="light" />
      <ScrollView contentContainerStyle={styles.scroll} bounces={false} showsVerticalScrollIndicator={false}>
        <View style={[styles.hero, { height: heroHeight }]}>
          <Image
            source={communityArtwork(dest)}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            contentPosition={{ top: '60%', left: '50%' }}
          />
          <WaveEdge color={theme.background} accent={theme.primarySurface} height={56} />
        </View>

        <SafeAreaView edges={['bottom']} style={styles.content}>
          <View style={[styles.check, { backgroundColor: theme.successSurface, borderColor: theme.background }]}>
            <Ionicons name="checkmark" size={30} color={theme.success} />
          </View>
          <ThemedText style={styles.title} accessibilityRole="header">
            You&apos;re in the{'\n'}right place
          </ThemedText>
          <ThemedText style={styles.body} themeColor="textSecondary">
            <ThemedText style={[styles.body, styles.strong]}>{result.community.name}</ThemedText>
            {' '}is ready for you. Meet people, discover events and find useful local support.
          </ThemedText>

          <View style={styles.actions}>
            <PrimaryButton
              label="Explore my community"
              onPress={() => void leave('home')}
              loading={leaving === 'home'}
              disabled={leaving !== null}
              style={authStyles.cta}
            />
            <PrimaryButton
              label="Personalise my profile"
              variant="secondary"
              onPress={() => void leave('profile')}
              loading={leaving === 'profile'}
              disabled={leaving !== null}
              style={{ ...authStyles.cta, backgroundColor: theme.background, borderColor: theme.border }}
            />
            <ThemedText style={styles.hint} themeColor="textSecondary">
              Add a photo, bio and more whenever you like.
            </ThemedText>
          </View>
        </SafeAreaView>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: Spacing.three },
  pad: { paddingHorizontal: Spacing.four },
  scroll: { flexGrow: 1 },
  hero: { width: '100%', overflow: 'hidden' },
  content: {
    flex: 1,
    alignItems: 'center',
    paddingHorizontal: Spacing.four,
    paddingBottom: Spacing.four,
    gap: Spacing.three,
    marginTop: -40,
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
  },
  check: {
    width: 64,
    height: 64,
    borderRadius: 32,
    borderWidth: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { fontSize: 32, lineHeight: 38, fontWeight: '800', letterSpacing: -0.8, textAlign: 'center' },
  body: { fontSize: 15, lineHeight: 22, textAlign: 'center' },
  strong: { fontWeight: '700' },
  errorTitle: { fontSize: 22, lineHeight: 28, fontWeight: '800', textAlign: 'center' },
  actions: { alignSelf: 'stretch', gap: Spacing.two + 4, marginTop: Spacing.two },
  hint: { fontSize: 12, lineHeight: 16, textAlign: 'center' },
});
