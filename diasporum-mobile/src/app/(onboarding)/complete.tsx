/**
 * Onboarding completion — "You're in!".
 * Creates the home community membership via POST /me/onboarding/complete
 * (idempotent, backend-authoritative) on mount, then celebrates the join and
 * hands off to the main app or to Edit profile for optional personalisation.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';
import { PrimaryButton } from '@/shared/components/primary-button';
import { Orbits } from '@/shared/components/brand-art';
import { authStyles } from '@/features/authentication/components/auth-screen';
import { StatusIllustration } from '@/features/authentication/components/status-illustration';
import { createCommunityApi } from '@/features/communities/services/community-api';
import type { OnboardingCompleteResponse } from '@/features/communities/types/community-types';
import { useSession } from '@/core/session/session-provider';
import { ApiError } from '@/core/api/api-error';
import { BorderRadius, Spacing } from '@/shared/theme/spacing';
import { BrandPalette, StaticColors } from '@/constants/theme';

const RINGS = [
  { size: 200, opacity: 0.22 },
  { size: 290, opacity: 0.14 },
  { size: 384, opacity: 0.08 },
] as const;

/** Height of the artwork around the tick, and where each country sits on the middle ring. */
const STAGE = 384;
const FLAG = 52;
const FLAG_OFFSET = { x: 122, y: 78 } as const;

function FlagDisc({ flag, x, y }: { flag: string | undefined; x: number; y: number }) {
  if (!flag) return null;
  return (
    <View style={[styles.flag, { marginLeft: x - FLAG / 2, marginTop: y - FLAG / 2 }]}>
      <ThemedText style={styles.flagText}>{flag}</ThemedText>
    </View>
  );
}

/** Full-width button drawn for the violet background, the same in both themes. */
function BrandButton({
  label,
  onPress,
  solid = false,
  loading,
  disabled,
}: {
  label: string;
  onPress: () => void;
  solid?: boolean;
  loading: boolean;
  disabled: boolean;
}) {
  const color = solid ? BrandPalette.violet600 : StaticColors.white;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ busy: loading, disabled }}
      style={({ pressed }) => [styles.button, solid && styles.solid, pressed && styles.pressed]}>
      {loading ? (
        <ActivityIndicator color={color} />
      ) : (
        <ThemedText style={[styles.buttonText, { color }]}>{label}</ThemedText>
      )}
    </Pressable>
  );
}

export default function CompleteScreen() {
  const router = useRouter();
  const theme = useTheme();
  const { apiClient, refresh } = useSession();
  const { from, to, also } = useLocalSearchParams<{ from?: string; to?: string; also?: string }>();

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
      <View style={[styles.root, styles.center, styles.brand]}>
        <StatusBar style="light" />
        <ActivityIndicator size="large" color={StaticColors.white} />
        <ThemedText style={styles.white}>Setting up your community…</ThemedText>
      </View>
    );
  }

  if (error || !result) {
    return (
      <SafeAreaView style={[styles.root, { backgroundColor: theme.canvas }]}>
        <StatusBar style="auto" />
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

  return (
    <View style={[styles.root, styles.brand]}>
      <StatusBar style="light" />
      <SafeAreaView style={styles.root}>
        <ScrollView contentContainerStyle={styles.scroll} bounces={false} showsVerticalScrollIndicator={false}>
          <View style={styles.middle}>
            <View style={styles.stage}>
              <Orbits rings={RINGS} color={StaticColors.white} />
              <View style={styles.tick}>
                <Ionicons name="checkmark" size={58} color={BrandPalette.violet600} />
              </View>
              <View style={styles.flags} pointerEvents="none">
                <FlagDisc flag={from} x={-FLAG_OFFSET.x} y={-FLAG_OFFSET.y} />
              </View>
              <View style={styles.flags} pointerEvents="none">
                <FlagDisc flag={to} x={FLAG_OFFSET.x} y={FLAG_OFFSET.y} />
              </View>
            </View>
            <ThemedText style={[styles.white, styles.title]} accessibilityRole="header">
              You&apos;re in!
            </ThemedText>
            <ThemedText style={[styles.white, styles.line]}>
              {result.community.name} is ready for you.
            </ThemedText>
          </View>

          <View style={styles.actions}>
            <BrandButton
              label="Explore my community"
              solid
              onPress={() => void leave('home')}
              loading={leaving === 'home'}
              disabled={leaving !== null}
            />
            <BrandButton
              label="Add a photo and bio"
              onPress={() => void leave('profile')}
              loading={leaving === 'profile'}
              disabled={leaving !== null}
            />
          </View>
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: Spacing.three },
  brand: { backgroundColor: BrandPalette.violet600 },
  white: { color: StaticColors.white },
  pad: { paddingHorizontal: Spacing.four },
  scroll: {
    flexGrow: 1,
    paddingHorizontal: Spacing.four,
    paddingBottom: Spacing.three,
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
  },
  middle: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', gap: Spacing.two },
  stage: { height: STAGE, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center' },
  tick: {
    width: 112,
    height: 112,
    borderRadius: 56,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: StaticColors.white,
  },
  flags: { position: 'absolute', left: '50%', top: '50%', width: 0, height: 0 },
  flag: {
    width: FLAG,
    height: FLAG,
    borderRadius: FLAG / 2,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: StaticColors.white,
  },
  flagText: { fontSize: 26, lineHeight: 34 },
  title: { fontSize: 36, lineHeight: 44, fontWeight: '800', letterSpacing: -1, textAlign: 'center' },
  line: { fontSize: 17, lineHeight: 25, textAlign: 'center' },
  body: { fontSize: 15, lineHeight: 22, textAlign: 'center' },
  errorTitle: { fontSize: 22, lineHeight: 28, fontWeight: '800', textAlign: 'center' },
  actions: { alignSelf: 'stretch', gap: Spacing.two },
  button: {
    minHeight: 52,
    borderRadius: BorderRadius.full,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.four,
  },
  solid: { backgroundColor: StaticColors.white },
  pressed: { opacity: 0.85 },
  buttonText: { fontSize: 16, lineHeight: 22, fontWeight: '600' },
});
