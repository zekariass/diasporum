/** Onboarding step 2: both countries, lit up on the globe as they are chosen. */
import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { GlobePalette } from '@/constants/colors';
import { t, type TranslationKey } from '@/core/i18n';
import type { CountryView } from '@/features/communities/types/community-types';
import { GlobeButton, GlobeNote, globeTextStyles } from '@/features/globe/components/globe-controls';
import { GlobeBlock } from '@/features/globe/components/globe-screen';
import { GlobeText } from '@/features/globe/components/globe-text';
import { Rise } from '@/features/globe/components/motion';
import { useGlobeFrame } from '@/features/globe/hooks/use-globe-frame';
import { countriesLayout, screenLayout } from '@/features/globe/layout';

import { quickCountries, shortCountryName, type CountryQuestion } from '../utils/quick-countries';
import { CountryPickerSheet } from './country-picker-sheet';

const QUESTIONS = {
  origin: {
    caption: 'onboarding.originCaption',
    title: 'onboarding.originTitle',
    subtitle: 'onboarding.originSubtitle',
    icon: 'flag-outline',
  },
  current: {
    caption: 'onboarding.currentCaption',
    title: 'onboarding.currentTitle',
    subtitle: 'onboarding.currentSubtitle',
    icon: 'home-outline',
  },
} as const satisfies Record<CountryQuestion, { caption: TranslationKey; title: TranslationKey; subtitle: TranslationKey; icon: string }>;

export function CountriesStep({
  countries,
  originId,
  currentId,
  onPick,
  loading,
  loadError,
  onRetry,
  saving,
  saveError,
  onContinue,
}: {
  countries: readonly CountryView[];
  originId: string | null;
  currentId: string | null;
  onPick: (question: CountryQuestion, country: CountryView) => void;
  loading: boolean;
  loadError: string | null;
  onRetry: () => void;
  saving: boolean;
  saveError: string | null;
  onContinue: () => void;
}) {
  const frame = useGlobeFrame();
  const { titleTop, bottom } = screenLayout(frame);
  const { contentTop } = countriesLayout(frame);
  const [asking, setAsking] = useState<CountryQuestion>('origin');
  const [open, setOpen] = useState(false);

  const answers = { origin: originId, current: currentId };
  const chosenId = answers[asking];
  const title = t(QUESTIONS[asking].title);
  const subtitle = t(QUESTIONS[asking].subtitle);
  const { icon } = QUESTIONS[asking];

  const pick = (country: CountryView) => {
    onPick(asking, country);
    // The first answer leads straight to the second question.
    if (asking === 'origin' && !currentId) setAsking('current');
  };

  const row = (question: CountryQuestion) => {
    const country = countries.find((c) => c.id === answers[question]);
    const active = asking === question;
    return (
      <Pressable
        key={question}
        onPress={() => {
          setAsking(question);
          setOpen(true);
        }}
        accessibilityRole="button"
        accessibilityLabel={t('onboarding.countryRowLabel', {
          question: t(QUESTIONS[question].title),
          country: country?.name ?? t('common.notSelected'),
        })}
        accessibilityHint={t('onboarding.opensCountryList')}
        accessibilityState={{ selected: active }}
        style={({ pressed }) => [styles.row, active && styles.rowActive, pressed && styles.pressed]}>
        <GlobeText style={styles.caption}>{t(QUESTIONS[question].caption)}</GlobeText>
        <GlobeText style={styles.value} numberOfLines={1}>
          {country ? `${country.flagEmoji ?? ''} ${country.name}`.trim() : t('onboarding.chooseCountry')}
        </GlobeText>
      </Pressable>
    );
  };

  return (
    <>
      <GlobeBlock top={titleTop}>
        <Rise delay={100}>
          <GlobeText style={[globeTextStyles.title, globeTextStyles.centred]} accessibilityRole="header">
            {t('onboarding.countriesTitle')}
          </GlobeText>
        </Rise>
      </GlobeBlock>

      <GlobeBlock top={contentTop}>
        <Rise delay={300}>
          {row('origin')}
          {row('current')}
          {loadError ? (
            <Pressable
              onPress={onRetry}
              accessibilityRole="button"
              accessibilityLabel={`${loadError} ${t('common.retry')}`}
              style={({ pressed }) => [styles.retry, pressed && styles.pressed]}>
              <GlobeText style={styles.retryText} numberOfLines={2}>
                {loadError} <GlobeText style={styles.retryAction}>{t('common.retry')}</GlobeText>
              </GlobeText>
            </Pressable>
          ) : (
            <View style={styles.tiles}>
              {loading
                ? [0, 1, 2, 3].map((i) => <View key={i} style={[styles.tile, styles.tileLoading]} />)
                : quickCountries(countries, asking, chosenId).map((country) => {
                    const chosen = country.id === chosenId;
                    return (
                      <Pressable
                        key={country.id}
                        onPress={() => pick(country)}
                        accessibilityRole="button"
                        accessibilityLabel={`${title} ${country.name}`}
                        accessibilityState={{ selected: chosen }}
                        style={({ pressed }) => [
                          styles.tile,
                          chosen && styles.tileChosen,
                          pressed && styles.pressed,
                        ]}>
                        <GlobeText style={styles.tileFlag}>{country.flagEmoji ?? '🌍'}</GlobeText>
                        <GlobeText style={styles.tileName} numberOfLines={1}>
                          {shortCountryName(country)}
                        </GlobeText>
                      </Pressable>
                    );
                  })}
            </View>
          )}
        </Rise>
      </GlobeBlock>

      <GlobeBlock bottom={bottom}>
        <Rise delay={400}>
          <GlobeButton
            label={t('onboarding.findCommunity')}
            onPress={onContinue}
            loading={saving}
            disabled={!originId || !currentId}
          />
          {saveError ? (
            <GlobeNote error>{saveError}</GlobeNote>
          ) : (
            <GlobeNote>{t('onboarding.homeChangeLimit')}</GlobeNote>
          )}
        </Rise>
      </GlobeBlock>

      <CountryPickerSheet
        visible={open}
        title={title}
        subtitle={subtitle}
        icon={icon}
        countries={countries}
        selectedId={chosenId}
        onSelect={pick}
        onClose={() => setOpen(false)}
        loading={loading}
        error={loadError}
        onRetry={onRetry}
      />
    </>
  );
}

const styles = StyleSheet.create({
  row: {
    height: 52,
    borderRadius: 16,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  rowActive: { backgroundColor: GlobePalette.activeRow },
  pressed: { opacity: 0.7 },
  caption: { fontSize: 16, lineHeight: 22, color: GlobePalette.mutedText },
  value: { flexShrink: 1, fontSize: 18, lineHeight: 24, fontWeight: '700', letterSpacing: -0.3 },
  tiles: { marginTop: 10, flexDirection: 'row', gap: 8 },
  tile: {
    flex: 1,
    height: 66,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: GlobePalette.border,
    backgroundColor: GlobePalette.body,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  tileChosen: { borderColor: GlobePalette.light },
  tileLoading: { borderColor: GlobePalette.idle, opacity: 0.6 },
  tileFlag: { fontSize: 24, lineHeight: 30 },
  tileName: { fontSize: 13, lineHeight: 18, fontWeight: '600', paddingHorizontal: 4 },
  retry: { marginTop: 10, minHeight: 66, justifyContent: 'center', paddingHorizontal: 14 },
  retryText: { fontSize: 14, lineHeight: 20, textAlign: 'center', color: GlobePalette.mutedText },
  retryAction: { fontSize: 14, lineHeight: 20, fontWeight: '600' },
});
