/**
 * Onboarding step 3 of 3 — "Meet your community".
 * Shows the home community derived from origin + current country
 * (GET /me/onboarding/community-preview). "Join community" continues to the
 * completion screen, which creates the membership via
 * POST /me/onboarding/complete. A pair with no community picks some to read.
 */

import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { useRouter } from 'expo-router';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';

import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';
import { PrimaryButton } from '@/shared/components/primary-button';
import { authStyles } from '@/features/authentication/components/auth-screen';
import { StatusIllustration } from '@/features/authentication/components/status-illustration';
import { OnboardingTopBar } from '@/features/onboarding/components/onboarding-top-bar';
import { OtherCommunitiesSheet } from '@/features/onboarding/components/other-communities-sheet';
import { NoCommunityYet } from '@/features/onboarding/components/no-community-yet';
import { toggleChoice } from '@/features/onboarding/utils/starting-communities';
import { StepHeading } from '@/features/onboarding/components/onboarding-ui';
import { communityArtwork } from '@/features/onboarding/utils/community-artwork';
import { createCommunityApi } from '@/features/communities/services/community-api';
import type { CommunityPreviewResponse, CountryView } from '@/features/communities/types/community-types';
import { useSession } from '@/core/session/session-provider';
import { ApiError } from '@/core/api/api-error';
import { BorderRadius, Elevation, Spacing } from '@/shared/theme/spacing';

const HOME_PERKS = ['Posting here is free', 'Join others to read and reply for free'] as const;

function CountryName({ country }: { country: CountryView | null | undefined }) {
  if (!country) return null;
  return (
    <View style={styles.country}>
      {country.flagEmoji ? <ThemedText style={styles.countryText}>{country.flagEmoji}</ThemedText> : null}
      <ThemedText style={styles.countryText} themeColor="textSecondary" numberOfLines={1}>
        {country.name}
      </ThemedText>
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
          <StepHeading title="Meet your community" />

          <View
            style={[styles.card, { backgroundColor: theme.canvas, borderColor: theme.border }]}
            accessible
            accessibilityLabel={`${community.name}. Your home community.`}>
            <View style={styles.cardImage}>
              <Image
                source={communityArtwork(destinationCountry?.iso2)}
                style={StyleSheet.absoluteFill}
                contentFit="cover"
                contentPosition={{ top: '55%', left: '50%' }}
              />
              <View style={[styles.badge, { backgroundColor: theme.canvas }]}>
                <Ionicons name="home" size={12} color={theme.primary} />
                <ThemedText style={[styles.badgeText, { color: theme.primary }]}>Your home</ThemedText>
              </View>
            </View>
            <View style={styles.cardBody}>
              <ThemedText style={styles.communityName}>{community.name}</ThemedText>
              <View style={styles.countries}>
                <CountryName country={originCountry} />
                <Ionicons name="arrow-forward" size={14} color={theme.textSecondary} />
                <CountryName country={destinationCountry} />
              </View>
              <View style={[styles.rule, { backgroundColor: theme.border }]} />
              {HOME_PERKS.map((perk) => (
                <View key={perk} style={styles.perk}>
                  <Ionicons name="checkmark-circle" size={20} color={theme.primary} />
                  <ThemedText style={styles.perkText}>{perk}</ThemedText>
                </View>
              ))}
            </View>
          </View>

          <PrimaryButton
            label={extras.length > 0 ? `Other communities (${extras.length} added)` : '+ Add other communities'}
            variant="ghost"
            onPress={() => setOthersOpen(true)}
            style={authStyles.cta}
          />
        </ScrollView>

        <View style={styles.footer}>
          <PrimaryButton
            label="Join community"
            onPress={() =>
              router.push({
                pathname: '/(onboarding)/complete',
                params: {
                  ...(destinationCountry?.iso2 ? { dest: destinationCountry.iso2 } : {}),
                  ...(originCountry?.flagEmoji ? { from: originCountry.flagEmoji } : {}),
                  ...(destinationCountry?.flagEmoji ? { to: destinationCountry.flagEmoji } : {}),
                  ...(extras.length > 0 ? { also: extras.join(',') } : {}),
                },
              } as never)}
            style={authStyles.cta}
          />
          <ThemedText style={styles.note} themeColor="textTertiary">
            Posting in other communities needs Premium.
          </ThemedText>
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
    <View style={[styles.root, { backgroundColor: theme.canvas }]}>
      <StatusBar style="auto" />
      <SafeAreaView style={styles.flex}>
        <OnboardingTopBar step={2} onBack={goBack} />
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
    paddingTop: Spacing.three,
    paddingBottom: Spacing.three,
    gap: Spacing.four - 4,
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
  },
  card: { borderWidth: 1, borderRadius: BorderRadius.xl, ...Elevation[2] },
  cardImage: {
    height: 200,
    overflow: 'hidden',
    borderTopLeftRadius: BorderRadius.xl,
    borderTopRightRadius: BorderRadius.xl,
  },
  badge: {
    position: 'absolute',
    top: Spacing.three - 4,
    left: Spacing.three - 4,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: Spacing.three - 4,
    paddingVertical: 6,
    borderRadius: BorderRadius.full,
  },
  badgeText: { fontSize: 13, lineHeight: 18, fontWeight: '700' },
  cardBody: { padding: Spacing.three + 4, gap: Spacing.two + 2 },
  communityName: { fontSize: 22, lineHeight: 28, fontWeight: '800', letterSpacing: -0.3 },
  countries: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: Spacing.two },
  country: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 },
  countryText: { fontSize: 14, lineHeight: 20, flexShrink: 1 },
  rule: { height: StyleSheet.hairlineWidth, marginVertical: Spacing.one },
  perk: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two + 2 },
  perkText: { flex: 1, fontSize: 15, lineHeight: 22 },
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
  note: { fontSize: 12, lineHeight: 16, textAlign: 'center' },
});
