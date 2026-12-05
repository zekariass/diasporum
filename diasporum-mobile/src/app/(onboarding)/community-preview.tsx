/**
 * Onboarding step 5 of 5 — "Your community is waiting".
 * Shows the home community derived from origin + current country
 * (GET /me/onboarding/community-preview). "Join community" continues to the
 * completion screen, which creates the membership via
 * POST /me/onboarding/complete. A pair with no community picks some to read.
 */

import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { useRouter } from 'expo-router';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';

import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';
import { PrimaryButton } from '@/shared/components/primary-button';
import { WaveEdge } from '@/shared/components/wave-edge';
import { authStyles } from '@/features/authentication/components/auth-screen';
import { StatusIllustration } from '@/features/authentication/components/status-illustration';
import { OnboardingTopBar } from '@/features/onboarding/components/onboarding-top-bar';
import { FlagBadge } from '@/features/onboarding/components/country-select-field';
import { OtherCommunitiesSheet } from '@/features/onboarding/components/other-communities-sheet';
import { NoCommunityYet } from '@/features/onboarding/components/no-community-yet';
import { toggleChoice } from '@/features/onboarding/utils/starting-communities';
import { OnboardingBackdrop } from '@/features/onboarding/components/onboarding-ui';
import { communityArtwork } from '@/features/onboarding/utils/community-artwork';
import { createCommunityApi } from '@/features/communities/services/community-api';
import type { CommunityPreviewResponse, CountryView } from '@/features/communities/types/community-types';
import { useSession } from '@/core/session/session-provider';
import { ApiError } from '@/core/api/api-error';
import { BorderRadius, Spacing } from '@/shared/theme/spacing';
import { BrandPalette } from '@/constants/theme';

function CountryPill({ country }: { country: CountryView | null | undefined }) {
  const theme = useTheme();
  if (!country) return null;
  return (
    <View style={[styles.pill, { backgroundColor: theme.backgroundElement }]}>
      <FlagBadge emoji={country.flagEmoji} size={20} />
      <ThemedText style={styles.pillText} numberOfLines={1}>{country.name}</ThemedText>
    </View>
  );
}

export default function CommunityPreviewScreen() {
  const router = useRouter();
  const theme = useTheme();
  const { apiClient } = useSession();

  const [preview, setPreview] = useState<CommunityPreviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [othersOpen, setOthersOpen] = useState(false);
  const [extras, setExtras] = useState<string[]>([]);
  const [noCommunity, setNoCommunity] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    setNoCommunity(false);
    try {
      setPreview(await createCommunityApi(apiClient).communityPreview());
    } catch (err) {
      // 404: no community for the pair; 409: it exists but is switched off.
      if (ApiError.isApiError(err) && (err.httpStatus === 404 || err.httpStatus === 409)) {
        setNoCommunity(true);
      } else if (ApiError.isApiError(err) && err.httpStatus === 422) {
        setError('Your countries are not set yet. Go back and choose them.');
      } else {
        setError(ApiError.isApiError(err) ? err.userMessage : 'Failed to load your community.');
      }
    } finally {
      setLoading(false);
    }
  }, [apiClient]);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, [load]);

  const goBack = () =>
    router.canGoBack() ? router.back() : router.replace('/(onboarding)/details' as never);

  let body: React.ReactNode;
  if (loading) {
    body = (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={theme.primary} />
        <ThemedText themeColor="textSecondary">Finding your community…</ThemedText>
      </View>
    );
  } else if (noCommunity) {
    body = <NoCommunityYet onStarted={() => router.replace('/(app)/(tabs)' as never)} onEditDetails={goBack} />;
  } else if (error || !preview) {
    body = (
      <View style={styles.center}>
        <StatusIllustration icon="compass-outline" tone="error" />
        <ThemedText style={styles.errorText} themeColor="textSecondary">
          {error ?? 'Failed to load your community.'}
        </ThemedText>
        <PrimaryButton label="Try again" onPress={() => void load()} style={authStyles.cta} />
        <PrimaryButton label="Edit my details" variant="ghost" onPress={goBack} style={authStyles.cta} />
      </View>
    );
  } else {
    const { community, originCountry, destinationCountry } = preview;
    body = (
      <>
        <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
          <View style={styles.heading}>
            <ThemedText style={styles.title} accessibilityRole="header">
              Your community is waiting
            </ThemedText>
            <ThemedText style={styles.subtitle} themeColor="textSecondary">
              Based on your details, we found a place to start.
            </ThemedText>
          </View>

          <View
            style={[styles.card, { backgroundColor: theme.background, borderColor: theme.border }]}
            accessible
            accessibilityLabel={`${community.name}. Your home community.`}>
            <View style={styles.cardImage}>
              <Image
                source={communityArtwork(destinationCountry?.iso2)}
                style={StyleSheet.absoluteFill}
                contentFit="cover"
                contentPosition={{ top: '62%', left: '50%' }}
              />
              <WaveEdge color={theme.background} height={26} />
              <View style={[styles.badge, { backgroundColor: theme.background }]}>
                <Ionicons name="home" size={12} color={theme.primary} />
                <ThemedText style={[styles.badgeText, { color: theme.primary }]}>
                  Your home community
                </ThemedText>
              </View>
            </View>
            <View style={styles.cardBody}>
              <ThemedText style={styles.communityName}>{community.name}</ThemedText>
              <ThemedText style={styles.communityDesc} themeColor="textSecondary">
                {community.description?.trim() || 'People, conversations and opportunities close to home.'}
              </ThemedText>
              <View style={styles.pills}>
                <CountryPill country={originCountry} />
                <CountryPill country={destinationCountry} />
              </View>
            </View>
          </View>
        </ScrollView>

        <View style={styles.footer}>
          <PrimaryButton
            label="Join community"
            onPress={() =>
              router.push({
                pathname: '/(onboarding)/complete',
                params: {
                  ...(destinationCountry?.iso2 ? { dest: destinationCountry.iso2 } : {}),
                  ...(extras.length > 0 ? { also: extras.join(',') } : {}),
                },
              } as never)}
            style={authStyles.cta}
          />
          <Pressable
            onPress={() => setOthersOpen(true)}
            accessibilityRole="button"
            hitSlop={8}
            style={styles.explore}>
            <ThemedText style={[styles.exploreText, { color: theme.primary }]}>
              {extras.length > 0 ? `Other communities (${extras.length} added)` : 'Add other communities'}
            </ThemedText>
          </Pressable>
          <View style={styles.noteRow}>
            <Ionicons name="lock-closed-outline" size={13} color={theme.textSecondary} />
            <ThemedText style={styles.note} themeColor="textSecondary">
              You can switch communities anytime.
            </ThemedText>
          </View>
        </View>

        <OtherCommunitiesSheet
          visible={othersOpen}
          onClose={() => setOthersOpen(false)}
          homeCommunityId={community.id}
          chosen={extras}
          onToggle={(id) => setExtras((c) => toggleChoice(c, id))}
        />
      </>
    );
  }

  return (
    <View style={[styles.root, { backgroundColor: theme.background }]}>
      <StatusBar style="auto" />
      <OnboardingBackdrop />
      <SafeAreaView style={styles.flex}>
        <OnboardingTopBar step={4} onBack={goBack} />
        {body}
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.three,
    paddingHorizontal: Spacing.four,
  },
  errorText: { fontSize: 15, lineHeight: 22, textAlign: 'center' },
  scroll: {
    flexGrow: 1,
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.four,
    paddingBottom: Spacing.three,
    gap: Spacing.four - 4,
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
  },
  heading: { gap: Spacing.two },
  title: { fontSize: 28, lineHeight: 34, fontWeight: '800', letterSpacing: -0.6 },
  subtitle: { fontSize: 15, lineHeight: 22 },
  card: {
    borderWidth: 1,
    borderRadius: BorderRadius.lg,
    overflow: 'hidden',
    shadowColor: BrandPalette.violet950,
    shadowOpacity: 0.08,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 3,
  },
  cardImage: { height: 170, overflow: 'hidden' },
  badge: {
    position: 'absolute',
    top: Spacing.three - 4,
    left: Spacing.three - 4,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: BorderRadius.full,
  },
  badgeText: { fontSize: 12, fontWeight: '700' },
  cardBody: { padding: Spacing.three, paddingTop: Spacing.one, gap: Spacing.two },
  communityName: { fontSize: 21, lineHeight: 26, fontWeight: '800', letterSpacing: -0.3 },
  communityDesc: { fontSize: 14, lineHeight: 20 },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two, marginTop: Spacing.one },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingLeft: 4,
    paddingRight: 12,
    paddingVertical: 4,
    borderRadius: BorderRadius.full,
    maxWidth: '100%',
  },
  pillText: { fontSize: 13, fontWeight: '600', flexShrink: 1 },
  footer: {
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.two,
    paddingBottom: Spacing.three,
    gap: Spacing.two,
    alignItems: 'center',
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
  },
  explore: { paddingVertical: Spacing.two },
  exploreText: { fontSize: 15, fontWeight: '700' },
  noteRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  note: { fontSize: 12, lineHeight: 16 },
});
