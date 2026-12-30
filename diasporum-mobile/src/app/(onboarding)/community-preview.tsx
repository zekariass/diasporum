/**
 * Onboarding step 3 of 3 — "Meet your community".
 * Shows the home community derived from origin + current country
 * (GET /me/onboarding/community-preview). "Join community" continues to the
 * completion screen, which creates the membership via
 * POST /me/onboarding/complete. A pair with no community picks some to read.
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import Svg, { Path } from 'react-native-svg';

import { GlobePalette } from '@/constants/colors';
import { ApiError } from '@/core/api/api-error';
import { t } from '@/core/i18n';
import { useSession } from '@/core/session/session-provider';
import { createCommunityApi } from '@/features/communities/services/community-api';
import type { CommunityPreviewResponse } from '@/features/communities/types/community-types';
import {
  GlobeButton,
  GlobeCheck,
  GlobeNote,
  globeTextStyles,
} from '@/features/globe/components/globe-controls';
import { GlobeBlock, GlobeScreen } from '@/features/globe/components/globe-screen';
import { GlobeText } from '@/features/globe/components/globe-text';
import { Rise, useGlobeTransition } from '@/features/globe/components/motion';
import { useGlobeFrame } from '@/features/globe/hooks/use-globe-frame';
import { communityLayout, countriesLayout, screenLayout } from '@/features/globe/layout';
import { countryPoint, type GlobeScene } from '@/features/globe/scenes';
import { NoCommunityYet } from '@/features/onboarding/components/no-community-yet';
import { OnboardingTopBar } from '@/features/onboarding/components/onboarding-top-bar';
import { OtherCommunitiesSheet } from '@/features/onboarding/components/other-communities-sheet';
import { useCountriesById } from '@/features/onboarding/hooks/use-countries-by-id';
import { splitCommunityName } from '@/features/onboarding/utils/community-name';
import { toggleChoice } from '@/features/onboarding/utils/starting-communities';

const HOME_PERKS = ['onboarding.perkPostFree', 'onboarding.perkReadFree'] as const;

/** A quick answer should not flash a loading message. */
const LOADING_DELAY_MS = 500;

export default function CommunityPreviewScreen() {
  const router = useRouter();
  const { apiClient, session } = useSession();
  const frame = useGlobeFrame();
  const transition = useGlobeTransition();
  const { leave } = transition;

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
        setError(t('onboarding.countriesNotSet'));
      } else {
        setError(ApiError.isApiError(err) ? err.userMessage : t('onboarding.communityLoadFailed'));
      }
    } finally {
      setLoading(false);
    }
  }, [apiClient]);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, [load]);

  const goBack = () =>
    leave(() =>
      router.canGoBack() ? router.back() : router.replace('/(onboarding)/details?step=countries' as never));

  // The preview names both countries; until it answers, use the profile's.
  const countries = useCountriesById(apiClient);
  const codeOf = (id: string | null | undefined) => (id ? countries.get(id)?.iso2 : undefined);
  const fromCode = preview?.originCountry?.iso2 ?? codeOf(session?.profile?.originCountryId);
  const homeCode = preview?.destinationCountry?.iso2 ?? codeOf(session?.profile?.currentCountryId);
  const found = !loading && !error && preview !== null;
  const known = Boolean(fromCode && homeCode);

  const scene = useMemo<GlobeScene | null>(() => {
    const from = countryPoint(fromCode);
    const home = countryPoint(homeCode);
    if (found) return { kind: 'community', from, home };
    if (noCommunity) return { kind: 'waiting', from, home };
    // Coming from the countries step the globe already shows both: leave it.
    return known ? { kind: 'countries', from, home } : null;
  }, [found, noCommunity, known, fromCode, homeCode]);

  const { bottom } = screenLayout(frame);
  let body: React.ReactNode;
  if (found) {
    const { community, originCountry, destinationCountry } = preview;
    const [people, place] = splitCommunityName(community.name);
    body = (
      <>
        <GlobeBlock top={communityLayout(frame).contentTop}>
          <Rise delay={1000}>
            <GlobeText style={styles.eyebrow}>{t('onboarding.homeCommunity')}</GlobeText>
          </Rise>
          <View style={styles.name} accessible accessibilityRole="header" accessibilityLabel={community.name}>
            <Rise delay={1100}>
              <GlobeText style={styles.nameText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.4}>
                {people}
              </GlobeText>
            </Rise>
            {place ? (
              <Rise delay={1200}>
                <GlobeText style={styles.nameText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.4}>
                  {place}
                </GlobeText>
              </Rise>
            ) : null}
          </View>
          <Rise delay={1400} style={styles.perks}>
            {HOME_PERKS.map((perk) => (
              <View key={perk} style={styles.perk}>
                <GlobeCheck />
                <GlobeText style={styles.perkText}>{t(perk)}</GlobeText>
              </View>
            ))}
          </Rise>
          <Rise delay={1500}>
            <Pressable
              onPress={() => setOthersOpen(true)}
              accessibilityRole="button"
              accessibilityLabel={
                extras.length > 0
                  ? t('onboarding.addOtherCommunitiesCount', { count: extras.length })
                  : t('onboarding.addOtherCommunities')
              }
              style={({ pressed }) => [styles.others, pressed && styles.pressed]}>
              <GlobeText style={styles.othersText}>
                {extras.length > 0
                  ? t('onboarding.otherCommunitiesCount', { count: extras.length })
                  : t('onboarding.addOtherCommunities')}
              </GlobeText>
              <Svg width={20} height={20} viewBox="0 0 24 24">
                <Path
                  d="M12 5v14M5 12h14"
                  fill="none"
                  stroke={GlobePalette.white}
                  strokeWidth={2.4}
                  strokeLinecap="round"
                />
              </Svg>
            </Pressable>
          </Rise>
        </GlobeBlock>

        <GlobeBlock bottom={bottom}>
          <Rise delay={1600}>
            <GlobeButton
              label={t('onboarding.joinCommunity')}
              onPress={() =>
                leave(() =>
                  router.push({
                    pathname: '/(onboarding)/complete',
                    params: {
                      ...(originCountry?.iso2 ? { from: originCountry.iso2 } : {}),
                      ...(destinationCountry?.iso2 ? { to: destinationCountry.iso2 } : {}),
                      ...(extras.length > 0 ? { also: extras.join(',') } : {}),
                    },
                  } as never))}
            />
            <GlobeNote>{t('onboarding.postingNeedsPremium')}</GlobeNote>
          </Rise>
        </GlobeBlock>

        <OtherCommunitiesSheet
          visible={othersOpen}
          onClose={() => setOthersOpen(false)}
          homeCommunityId={community.id}
          chosen={extras}
          onToggle={(id) => setExtras((c) => toggleChoice(c, id))}
        />
      </>
    );
  } else if (noCommunity) {
    body = <NoCommunityYet onStarted={() => router.replace('/(app)/(tabs)' as never)} onEditDetails={goBack} />;
  } else if (loading) {
    body = (
      <GlobeBlock top={countriesLayout(frame).contentTop}>
        <Rise delay={LOADING_DELAY_MS}>
          <View accessible accessibilityRole="progressbar" accessibilityLabel={t('onboarding.findingCommunity')}>
            <GlobeText style={styles.status}>{t('onboarding.findingCommunity')}</GlobeText>
          </View>
        </Rise>
      </GlobeBlock>
    );
  } else {
    body = (
      <>
        <GlobeBlock top={countriesLayout(frame).contentTop}>
          <Rise>
            <GlobeText style={[globeTextStyles.title, globeTextStyles.centred]} accessibilityRole="header">
              {t('onboarding.couldNotLoadIt')}
            </GlobeText>
            <GlobeText style={styles.status} accessibilityRole="alert">
              {error ?? t('onboarding.communityLoadFailed')}
            </GlobeText>
          </Rise>
        </GlobeBlock>
        <GlobeBlock bottom={bottom}>
          <Rise delay={100} style={styles.actions}>
            <GlobeButton label={t('common.retry')} onPress={() => void load()} />
            <GlobeButton label={t('onboarding.changeCountries')} variant="plain" onPress={goBack} />
          </Rise>
        </GlobeBlock>
      </>
    );
  }

  return (
    <GlobeScreen scene={scene} transition={transition}>
      <OnboardingTopBar step={2} onBack={goBack} />
      {body}
    </GlobeScreen>
  );
}

const styles = StyleSheet.create({
  eyebrow: { fontSize: 16, lineHeight: 22, fontWeight: '500', color: GlobePalette.light },
  // iOS sets large type a little high in a tight line.
  name: { marginTop: 2, top: Platform.OS === 'ios' ? 3 : 0 },
  nameText: { fontSize: 50, lineHeight: 52, fontWeight: '700', letterSpacing: -1.9 },
  perks: { marginTop: 16, gap: 6 },
  perk: { flexDirection: 'row', gap: 10 },
  perkText: { flex: 1, fontSize: 15, lineHeight: 22 },
  others: {
    marginTop: 14,
    height: 48,
    borderRadius: 24,
    borderWidth: 1.5,
    borderColor: GlobePalette.border,
    backgroundColor: GlobePalette.body,
    paddingHorizontal: 18,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  othersText: { fontSize: 15, lineHeight: 22, fontWeight: '600' },
  pressed: { opacity: 0.7 },
  status: { marginTop: 8, fontSize: 16, lineHeight: 24, textAlign: 'center', color: GlobePalette.softText },
  actions: { gap: 8 },
});
