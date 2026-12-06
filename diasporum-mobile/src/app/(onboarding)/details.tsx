/**
 * The first two onboarding steps:
 *   1. About you (name and username)  2. Your two countries
 * Answers are kept locally and saved together in a single PATCH /me/profile,
 * which completes the profile; the two countries then determine the home
 * community shown on the next screen (step 3).
 * Photo, bio and date of birth are optional and live in Edit profile.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  BackHandler,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';
import { PrimaryButton } from '@/shared/components/primary-button';
import { AuthField, type AuthFieldHandle } from '@/features/authentication/components/auth-field';
import { authStyles, ErrorBanner } from '@/features/authentication/components/auth-screen';
import { OnboardingTopBar } from '@/features/onboarding/components/onboarding-top-bar';
import { CountrySelectField } from '@/features/onboarding/components/country-select-field';
import {
  JourneyBand,
  StepHeading,
  SuggestionChip,
} from '@/features/onboarding/components/onboarding-ui';
import { useOnboarding } from '@/features/onboarding/hooks/use-onboarding';
import { createTaxonomyApi } from '@/features/onboarding/services/taxonomy-api';
import {
  suggestUsername,
  usernameSuggestions,
} from '@/features/onboarding/utils/username-suggestions';
import { createProfileApi } from '@/features/profile/services/profile-api';
import type { UpdateProfileRequest } from '@/features/profile/types/profile-types';
import type { CountryView } from '@/features/communities/types/community-types';
import { useSession } from '@/core/session/session-provider';
import { ApiError } from '@/core/api/api-error';
import { Spacing } from '@/shared/theme/spacing';

const USERNAME_PATTERN = /^[a-z0-9_]{3,20}$/;

type UsernameStatus = 'idle' | 'checking' | 'available' | 'taken' | 'invalid' | 'reserved';
type Question = 'name' | 'username' | 'origin' | 'current';
type Page = 'about' | 'countries';
const PAGES: readonly Page[] = ['about', 'countries'];
const PAGE_QUESTIONS: Record<Page, readonly Question[]> = {
  about: ['name', 'username'],
  countries: ['origin', 'current'],
};

export default function OnboardingDetailsScreen() {
  const router = useRouter();
  const theme = useTheme();
  const { apiClient } = useSession();
  const { session, updateProfile } = useOnboarding();
  const profile = session?.profile ?? null;

  // Wizard position + direction (for the slide-in animation).
  const [nav, setNav] = useState({ index: 0, dir: 1 });
  const page = PAGES[nav.index];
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

  const profileApi = useMemo(() => createProfileApi(apiClient), [apiClient]);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const nameRef = useRef<AuthFieldHandle>(null);
  const usernameRef = useRef<AuthFieldHandle>(null);
  const [enter] = useState(() => new Animated.Value(1));

  const loadCountries = useCallback(async () => {
    setCountriesLoading(true);
    setCountriesError(null);
    try {
      const res = await createTaxonomyApi(apiClient).countries({ active: true });
      setCountries(res.items);
    } catch (err) {
      setCountriesError(ApiError.isApiError(err) ? err.userMessage : 'Failed to load countries.');
    } finally {
      setCountriesLoading(false);
    }
  }, [apiClient]);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void loadCountries(); }, [loadCountries]);

  const isFirstStep = useRef(true);

  // Slide the new page in whenever the step changes.
  // Skip the animation on the very first mount so the name field is
  // immediately visible and focusable (enter starts at 1).
  useEffect(() => {
    if (isFirstStep.current) {
      isFirstStep.current = false;
      return;
    }
    enter.setValue(0);
    Animated.timing(enter, { toValue: 1, duration: 260, useNativeDriver: false }).start();
  }, [nav.index, enter]);

  // Focus the name field while it is still empty. A short delay (just longer
  // than the 260 ms slide) rather than autoFocus, so there is no race with a
  // keyboard still being dismissed.
  const nameEmpty = useRef(!displayName);
  useEffect(() => {
    if (nav.index !== 0 || !nameEmpty.current) return;
    const id = setTimeout(() => nameRef.current?.focus(), 300);
    return () => clearTimeout(id);
  }, [nav.index]);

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
      } catch {
        setUsernameStatus('idle');
      }
    },
    [profileApi, profile?.username],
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

  const errors: Record<Question, string | null> = {
    name: !displayName.trim()
      ? 'Tell us what to call you.'
      : displayName.trim().length > 80 ? 'Maximum 80 characters.' : null,
    username: !username
      ? 'Choose a username.'
      : !USERNAME_PATTERN.test(username) || usernameStatus === 'invalid'
        ? '3–20 characters: lowercase letters, numbers and underscores.'
        : usernameStatus === 'taken' ? 'This username is taken.'
          : usernameStatus === 'reserved' ? 'This username is reserved.' : null,
    origin: !originId ? 'Select your country of origin.' : null,
    current: !currentId ? 'Select where you live now.' : null,
  };

  const goTo = (index: number) => {
    setAttempted(false);
    setNav((prev) => ({ index, dir: index >= prev.index ? 1 : -1 }));
  };

  const goBack = useCallback(() => {
    setAttempted(false);
    setNav((prev) => ({ index: Math.max(0, prev.index - 1), dir: -1 }));
  }, []);

  // Android hardware back returns to the previous step before leaving.
  useEffect(() => {
    if (nav.index === 0) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      goBack();
      return true;
    });
    return () => sub.remove();
  }, [nav.index, goBack]);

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
      router.push('/(onboarding)/community-preview' as never);
    } catch (err) {
      if (ApiError.isApiError(err) && err.httpStatus === 409) {
        setUsernameStatus('taken');
        goTo(PAGES.indexOf('about'));
      } else {
        setSaveError(ApiError.isApiError(err) ? err.userMessage : 'Could not save your details. Please try again.');
      }
    } finally {
      setSaving(false);
    }
  }

  function handleContinue() {
    if (saving) return;
    if (PAGE_QUESTIONS[page].some((q) => errors[q])) {
      setAttempted(true);
      return;
    }
    if (page === 'about' && usernameStatus === 'checking') return;
    if (nav.index < PAGES.length - 1) goTo(nav.index + 1);
    else void save();
  }

  const originCountry = countries.find((c) => c.id === originId);
  const currentCountry = countries.find((c) => c.id === currentId);
  const showError = (q: Question) => (attempted ? errors[q] : null);

  let body: React.ReactNode;
  if (page === 'about') {
    const suggestions = usernameSuggestions(displayName).filter((s) => s !== username);
    const usernameError =
      attempted || ['taken', 'reserved', 'invalid'].includes(usernameStatus) ? errors.username : null;
    const usernameHint =
      usernameStatus === 'checking' ? (
        <View style={styles.hintRow}>
          <ActivityIndicator size="small" color={theme.textSecondary} />
          <ThemedText style={styles.hint} themeColor="textSecondary">Checking availability…</ThemedText>
        </View>
      ) : usernameStatus === 'available' ? (
        <View style={styles.hintRow}>
          <Ionicons name="checkmark-circle" size={14} color={theme.success} />
          <ThemedText style={[styles.hint, { color: theme.success }]}>@{username} is available</ThemedText>
        </View>
      ) : (
        'Lowercase letters, numbers and underscores.'
      );
    body = (
      <>
        <StepHeading title="About you" subtitle="How your community will see you." />
        <AuthField
          ref={nameRef}
          label="Your name"
          value={displayName}
          onChangeText={handleNameChange}
          autoCapitalize="words"
          autoComplete="name"
          maxLength={80}
          returnKeyType="next"
          onSubmitEditing={() => usernameRef.current?.focus()}
          error={showError('name')}
        />
        <AuthField
          ref={usernameRef}
          label="Username"
          value={username}
          onChangeText={handleUsernameChange}
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="username"
          maxLength={20}
          returnKeyType="go"
          onSubmitEditing={handleContinue}
          error={usernameError}
          hint={usernameHint}
        />
        {suggestions.length > 0 ? (
          <View style={styles.chips}>
            {suggestions.map((s) => (
              <SuggestionChip
                key={s}
                label={`@${s}`}
                accessibilityLabel={`Use @${s}`}
                onPress={() => applyUsername(s, true)}
              />
            ))}
          </View>
        ) : null}
      </>
    );
  } else {
    body = (
      <>
        <StepHeading title="Your two countries" subtitle="Together they find your home community." />
        <JourneyBand originFlag={originCountry?.flagEmoji} currentFlag={currentCountry?.flagEmoji} />
        <CountrySelectField
          caption="I’m from"
          placeholder="Choose your country of origin"
          sheetSubtitle="Where your family and roots come from"
          icon="flag-outline"
          countries={countries}
          value={originId}
          onChange={setOriginId}
          loading={countriesLoading}
          loadError={countriesError}
          onRetry={() => void loadCountries()}
          error={showError('origin')}
        />
        <CountrySelectField
          caption="I live in"
          placeholder="Choose your current country"
          sheetSubtitle="The country you call home today"
          icon="home-outline"
          countries={countries}
          value={currentId}
          onChange={setCurrentId}
          loading={countriesLoading}
          loadError={countriesError}
          onRetry={() => void loadCountries()}
          error={showError('current')}
        />
      </>
    );
  }

  const isLast = nav.index === PAGES.length - 1;

  return (
    <View style={[styles.root, { backgroundColor: theme.canvas }]}>
      <StatusBar style="auto" />
      <SafeAreaView style={styles.flex}>
        <OnboardingTopBar step={nav.index} onBack={nav.index > 0 ? goBack : undefined} />
        <KeyboardAvoidingView
          style={styles.flex}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView
            contentContainerStyle={styles.scroll}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}>
            {saveError ? <ErrorBanner message={saveError} onDismiss={() => setSaveError(null)} /> : null}
            <Animated.View
              key={page}
              style={[
                styles.step,
                {
                  opacity: enter,
                  transform: [
                    {
                      translateX: enter.interpolate({
                        inputRange: [0, 1],
                        outputRange: [nav.dir * 28, 0],
                      }),
                    },
                  ],
                },
              ]}>
              {body}
            </Animated.View>
          </ScrollView>

          <View style={styles.footer}>
            {isLast ? (
              <ThemedText style={styles.note} themeColor="textTertiary">
                If you move, your home community can change once every 30 days.
              </ThemedText>
            ) : null}
            <PrimaryButton
              label="Continue"
              onPress={handleContinue}
              loading={saving}
              disabled={saving || (page === 'about' && usernameStatus === 'checking')}
              style={authStyles.cta}
            />
            {isLast ? null : (
              <ThemedText style={styles.note} themeColor="textTertiary">
                You can change both later.
              </ThemedText>
            )}
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  scroll: {
    flexGrow: 1,
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.three,
    paddingBottom: Spacing.four,
    gap: Spacing.three,
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
  },
  step: { gap: Spacing.four - 4 },
  hintRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginLeft: 2 },
  hint: { fontSize: 12, lineHeight: 16 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  footer: {
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.two,
    paddingBottom: Spacing.three,
    gap: Spacing.three - 4,
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
  },
  note: { fontSize: 13, lineHeight: 18, textAlign: 'center' },
});
