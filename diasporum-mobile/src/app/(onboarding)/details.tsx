/**
 * The first two onboarding steps:
 *   1. What's your name (name and username)  2. Your two countries
 * Answers are kept locally and saved together in a single PATCH /me/profile,
 * which completes the profile; the two countries then determine the home
 * community shown on the next screen (step 3).
 * Photo, bio and date of birth are optional and live in Edit profile.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BackHandler } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';

import { ApiError } from '@/core/api/api-error';
import { t } from '@/core/i18n';
import { useSession } from '@/core/session/session-provider';
import type { CountryView } from '@/features/communities/types/community-types';
import { GlobeScreen } from '@/features/globe/components/globe-screen';
import { useGlobeTransition } from '@/features/globe/components/motion';
import { useKeyboardTop } from '@/features/globe/hooks/use-keyboard-top';
import { NAME_FORM_HEIGHT } from '@/features/globe/layout';
import { countryPoint, type GlobeScene } from '@/features/globe/scenes';
import { CountriesStep } from '@/features/onboarding/components/countries-step';
import { NameStep, type UsernameHint } from '@/features/onboarding/components/name-step';
import { OnboardingTopBar } from '@/features/onboarding/components/onboarding-top-bar';
import { useOnboarding } from '@/features/onboarding/hooks/use-onboarding';
import { createTaxonomyApi } from '@/features/onboarding/services/taxonomy-api';
import type { CountryQuestion } from '@/features/onboarding/utils/quick-countries';
import {
  suggestUsername,
  usernameSuggestions,
} from '@/features/onboarding/utils/username-suggestions';
import { createProfileApi } from '@/features/profile/services/profile-api';
import type { UpdateProfileRequest } from '@/features/profile/types/profile-types';

const USERNAME_PATTERN = /^[a-z0-9_]{3,20}$/;

type UsernameStatus = 'idle' | 'checking' | 'available' | 'taken' | 'invalid' | 'reserved';
type Page = 'name' | 'countries';

export default function OnboardingDetailsScreen() {
  const router = useRouter();
  const { apiClient } = useSession();
  const { session, updateProfile } = useOnboarding();
  const profile = session?.profile ?? null;
  const transition = useGlobeTransition();
  const { leave, enter } = transition;

  // The community step sends people back here to change their countries.
  const params = useLocalSearchParams<{ step?: string }>();
  const [page, setPage] = useState<Page>(
    params.step === 'countries' && profile?.displayName && profile.username ? 'countries' : 'name',
  );
  const [attempted, setAttempted] = useState(false);

  const [displayName, setDisplayName] = useState(profile?.displayName ?? '');
  const [username, setUsername] = useState(
    profile?.username ?? suggestUsername(profile?.displayName ?? ''),
  );
  const [usernameEdited, setUsernameEdited] = useState(Boolean(profile?.username));
  const [usernameStatus, setUsernameStatus] = useState<UsernameStatus>('idle');
  const [originId, setOriginId] = useState<string | null>(profile?.originCountryId ?? null);
  const [currentId, setCurrentId] = useState<string | null>(profile?.currentCountryId ?? null);

  const [countries, setCountries] = useState<CountryView[]>([]);
  const [countriesLoading, setCountriesLoading] = useState(true);
  const [countriesError, setCountriesError] = useState<string | null>(null);

  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const [formHeight, setFormHeight] = useState(NAME_FORM_HEIGHT);
  const keyboardTop = useKeyboardTop();

  const profileApi = useMemo(() => createProfileApi(apiClient), [apiClient]);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Continue was pressed while the username was still being checked. */
  const continueAfterCheck = useRef(false);
  const [waiting, setWaiting] = useState(false);

  const loadCountries = useCallback(async () => {
    setCountriesLoading(true);
    setCountriesError(null);
    try {
      const res = await createTaxonomyApi(apiClient).countries({ active: true });
      setCountries(res.items);
    } catch (err) {
      setCountriesError(ApiError.isApiError(err) ? err.userMessage : t('onboarding.countriesLoadFailed'));
    } finally {
      setCountriesLoading(false);
    }
  }, [apiClient]);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void loadCountries(); }, [loadCountries]);

  const goTo = useCallback(
    (next: Page) =>
      leave(() => {
        setAttempted(false);
        setPage(next);
        enter();
      }),
    [leave, enter],
  );

  const checkUsername = useCallback(
    async (value: string) => {
      if (!value || value === profile?.username) {
        setUsernameStatus('idle');
        return;
      }
      if (!USERNAME_PATTERN.test(value)) {
        setUsernameStatus('invalid');
        return;
      }
      setUsernameStatus('checking');
      try {
        const res = await profileApi.usernameAvailability(value);
        setUsernameStatus(res.available ? 'available' : res.reason === 'RESERVED' ? 'reserved' : 'taken');
        if (res.available && continueAfterCheck.current) goTo('countries');
      } catch {
        // Saving checks it again.
        setUsernameStatus('idle');
        if (continueAfterCheck.current) goTo('countries');
      }
      continueAfterCheck.current = false;
      setWaiting(false);
    },
    [profileApi, profile?.username, goTo],
  );

  const scheduleCheck = useCallback(
    (value: string) => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      debounceRef.current = setTimeout(() => void checkUsername(value), 450);
    },
    [checkUsername],
  );

  useEffect(() => () => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
  }, []);

  // A username offered from a name we already had (social sign-in) needs checking too.
  const initialUsername = useRef(username);
  useEffect(() => {
    if (initialUsername.current) scheduleCheck(initialUsername.current);
  }, [scheduleCheck]);

  const applyUsername = (value: string, edited: boolean) => {
    setUsername(value);
    setUsernameEdited(edited);
    setUsernameStatus('idle');
    scheduleCheck(value);
  };

  const handleUsernameChange = (value: string) =>
    applyUsername(value.toLowerCase().replace(/\s+/g, ''), true);

  /** The username follows the name until the user types their own. */
  const handleNameChange = (value: string) => {
    setDisplayName(value);
    if (usernameEdited) return;
    const suggestion = suggestUsername(value);
    if (suggestion !== username) applyUsername(suggestion, false);
  };

  const nameError = !displayName.trim()
    ? t('onboarding.nameRequired')
    : displayName.trim().length > 80 ? t('onboarding.nameTooLong') : null;
  const usernameError = !username
    ? t('onboarding.usernameRequired')
    : usernameStatus === 'taken' ? t('onboarding.usernameTaken')
      : usernameStatus === 'reserved' ? t('onboarding.usernameReserved')
        : !USERNAME_PATTERN.test(username) ? t('onboarding.usernameRule') : null;

  let hint: UsernameHint;
  if (usernameError && (attempted || ['taken', 'reserved', 'invalid'].includes(usernameStatus))) {
    hint = { text: usernameError, tone: 'bad' };
  } else if (!username) {
    hint = { text: t('onboarding.usernameFollowsName'), tone: 'plain' };
  } else if (usernameStatus === 'checking') {
    hint = { text: t('onboarding.checkingAvailability'), tone: 'plain' };
  } else if (usernameStatus === 'available') {
    hint = { text: t('onboarding.usernameAvailable', { username }), tone: 'good' };
  } else {
    hint = { text: t('onboarding.usernameRule'), tone: 'plain' };
  }

  const goBack = useCallback(() => goTo('name'), [goTo]);

  // Android hardware back returns to the previous step before leaving.
  useEffect(() => {
    if (page === 'name') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      goBack();
      return true;
    });
    return () => sub.remove();
  }, [page, goBack]);

  async function save() {
    // Send only what changed: re-saving countries on an already-complete
    // profile would trigger a community reconcile server-side.
    const patch: UpdateProfileRequest = {};
    if (displayName.trim() !== profile?.displayName) patch.displayName = displayName.trim();
    if (username !== profile?.username) patch.username = username;
    if (originId !== profile?.originCountryId) patch.originCountryId = originId!;
    if (currentId !== profile?.currentCountryId) patch.currentCountryId = currentId!;

    setSaving(true);
    setSaveError(null);
    try {
      if (Object.keys(patch).length > 0) await updateProfile(patch);
      leave(() => router.push('/(onboarding)/community-preview' as never));
    } catch (err) {
      if (ApiError.isApiError(err) && err.httpStatus === 409) {
        setUsernameStatus('taken');
        goTo('name');
      } else {
        setSaveError(ApiError.isApiError(err) ? err.userMessage : t('onboarding.saveFailed'));
      }
    } finally {
      setSaving(false);
    }
  }

  function handleNameContinue() {
    if (nameError || usernameError) {
      setAttempted(true);
      return;
    }
    if (usernameStatus === 'checking') {
      continueAfterCheck.current = true;
      setWaiting(true);
      return;
    }
    goTo('countries');
  }

  function handleCountriesContinue() {
    if (!saving && originId && currentId) void save();
  }

  const pickCountry = (question: CountryQuestion, country: CountryView) => {
    setSaveError(null);
    if (question === 'origin') setOriginId(country.id);
    else setCurrentId(country.id);
  };

  const originCode = countries.find((c) => c.id === originId)?.iso2;
  const currentCode = countries.find((c) => c.id === currentId)?.iso2;
  const scene = useMemo<GlobeScene>(
    () =>
      page === 'name'
        ? { kind: 'name', formHeight, keyboardTop }
        : { kind: 'countries', from: countryPoint(originCode), home: countryPoint(currentCode) },
    [page, formHeight, keyboardTop, originCode, currentCode],
  );

  return (
    <GlobeScreen scene={scene} transition={transition}>
      <OnboardingTopBar step={page === 'name' ? 0 : 1} onBack={page === 'name' ? undefined : goBack} />
      {page === 'name' ? (
        <NameStep
          name={displayName}
          username={username}
          nameError={attempted ? nameError : null}
          hint={hint}
          suggestions={usernameSuggestions(displayName).filter((s) => s !== username)}
          formHeight={formHeight}
          keyboardTop={keyboardTop}
          onName={handleNameChange}
          onUsername={handleUsernameChange}
          onSuggestion={(s) => applyUsername(s, true)}
          onFormHeight={setFormHeight}
          onContinue={handleNameContinue}
          waiting={waiting}
        />
      ) : (
        <CountriesStep
          countries={countries}
          originId={originId}
          currentId={currentId}
          onPick={pickCountry}
          loading={countriesLoading}
          loadError={countriesError}
          onRetry={() => void loadCountries()}
          saving={saving}
          saveError={saveError}
          onContinue={handleCountriesContinue}
        />
      )}
    </GlobeScreen>
  );
}
