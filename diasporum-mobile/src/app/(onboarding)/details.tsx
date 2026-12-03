/**
 * "Create your profile": a four-question wizard, one question per screen.
 *   1. Your name  2. Your username  3. Country of origin  4. Where you live now
 * Answers are kept locally and saved together in a single PATCH /me/profile
 * on the last step, which completes the profile; the two countries then
 * determine the default community shown on the next screen (step 5).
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
  InfoPill,
  OnboardingBackdrop,
  StepHero,
  SuggestionChip,
} from '@/features/onboarding/components/onboarding-ui';
import { useOnboarding } from '@/features/onboarding/hooks/use-onboarding';
import { createTaxonomyApi } from '@/features/onboarding/services/taxonomy-api';
import {
  clearRegistrationName,
  pendingRegistrationName,
  suggestUsername,
  usernameSuggestions,
} from '@/features/onboarding/utils/pending-registration';
import { createProfileApi } from '@/features/profile/services/profile-api';
import type { UpdateProfileRequest } from '@/features/profile/types/profile-types';
import type { CountryView } from '@/features/communities/types/community-types';
import { useSession } from '@/core/session/session-provider';
import { ApiError } from '@/core/api/api-error';
import { Spacing } from '@/shared/theme/spacing';

const USERNAME_PATTERN = /^[a-z0-9_]{3,20}$/;

type UsernameStatus = 'idle' | 'checking' | 'available' | 'taken' | 'invalid' | 'reserved';
type Question = 'name' | 'username' | 'origin' | 'current';
const QUESTIONS: readonly Question[] = ['name', 'username', 'origin', 'current'];

export default function OnboardingDetailsScreen() {
  const router = useRouter();
  const theme = useTheme();
  const { apiClient } = useSession();
  const { session, updateProfile } = useOnboarding();
  const profile = session?.profile ?? null;

  // Wizard position + direction (for the slide-in animation).
  const [nav, setNav] = useState({ index: 0, dir: 1 });
  const question = QUESTIONS[nav.index];
  const [attempted, setAttempted] = useState(false);

  const [displayName, setDisplayName] = useState(
    profile?.displayName ?? pendingRegistrationName() ?? '',
  );
  const [username, setUsername] = useState(profile?.username ?? '');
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

  // Slide the new question in whenever the step changes.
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

  // Focus the text field for the current step after the slide animation
  // finishes. We use a small timeout (slightly longer than the 260 ms
  // animation) rather than autoFocus so there is no race with any in-progress
  // keyboard dismiss from the previous step.
  useEffect(() => {
    const id = setTimeout(() => {
      const q = QUESTIONS[nav.index];
      if (q === 'name') nameRef.current?.focus();
      else if (q === 'username') usernameRef.current?.focus();
    }, 300);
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

  const applyUsername = (value: string, edited: boolean) => {
    setUsername(value);
    setUsernameEdited(edited);
    setUsernameStatus('idle');
    scheduleCheck(value);
  };

  const handleUsernameChange = (value: string) =>
    applyUsername(value.toLowerCase().replace(/\s+/g, ''), true);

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

  // Android hardware back steps through the questions before leaving.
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
      clearRegistrationName();
      router.push('/(onboarding)/community-preview' as never);
    } catch (err) {
      if (ApiError.isApiError(err) && err.httpStatus === 409) {
        setUsernameStatus('taken');
        goTo(QUESTIONS.indexOf('username'));
      } else {
        setSaveError(ApiError.isApiError(err) ? err.userMessage : 'Could not save your details. Please try again.');
      }
    } finally {
      setSaving(false);
    }
  }

  function handleContinue() {
    if (saving) return;
    if (errors[question]) {
      setAttempted(true);
      return;
    }
    if (question === 'name') {
      // Offer a username derived from the name until the user types their own.
      const suggestion = suggestUsername(displayName);
      if (!usernameEdited && suggestion && suggestion !== username) applyUsername(suggestion, false);
    }
    if (question === 'username' && usernameStatus === 'checking') return;
    if (nav.index < QUESTIONS.length - 1) goTo(nav.index + 1);
    else void save();
  }

  const originCountry = countries.find((c) => c.id === originId);
  const currentCountry = countries.find((c) => c.id === currentId);
  const showError = (q: Question) => (attempted ? errors[q] : null);

  let body: React.ReactNode;
  switch (question) {
    case 'name':
      body = (
        <>
          <StepHero
            icon="person"
            title="What should we call you?"
            subtitle="This is the name your community will see on your posts and profile."
          />
          <AuthField
            ref={nameRef}
            label="Your name"
            icon="person-outline"
            value={displayName}
            onChangeText={setDisplayName}
            autoCapitalize="words"
            autoComplete="name"
            maxLength={80}
            returnKeyType="next"
            onSubmitEditing={handleContinue}
            error={showError('name')}
            hint="Use your real name so friends and family can recognise you."
          />
        </>
      );
      break;

    case 'username': {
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
          <StepHero
            icon="at"
            title="Pick your username"
            subtitle="People can find and mention you with it. You can change it later."
          />
          <AuthField
            ref={usernameRef}
            label="username"
            icon="at-outline"
            value={username}
            onChangeText={handleUsernameChange}
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="username"
            maxLength={20}
            returnKeyType="next"
            onSubmitEditing={handleContinue}
            error={usernameError}
            hint={usernameHint}
          />
          {suggestions.length > 0 ? (
            <View style={styles.suggestions}>
              <ThemedText style={styles.suggestionsLabel} themeColor="textSecondary">
                Suggestions
              </ThemedText>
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
            </View>
          ) : null}
        </>
      );
      break;
    }

    case 'origin':
      body = (
        <>
          <StepHero
            icon="flag"
            flag={originCountry?.flagEmoji}
            title="Where are your roots?"
            subtitle="We'll connect you with people who share your heritage, language and culture."
          />
          <CountrySelectField
            caption="Country of origin"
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
        </>
      );
      break;

    case 'current':
      body = (
        <>
          <StepHero
            icon="home"
            flag={currentCountry?.flagEmoji}
            title="Where do you live now?"
            subtitle="Together with your roots, this finds your home community nearby."
          />
          {originCountry ? (
            <InfoPill icon="flag-outline">
              Your roots: {originCountry.flagEmoji ? `${originCountry.flagEmoji} ` : ''}{originCountry.name}
            </InfoPill>
          ) : null}
          <CountrySelectField
            caption="Where you live now"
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
      break;
  }

  const isLast = nav.index === QUESTIONS.length - 1;

  return (
    <View style={[styles.root, { backgroundColor: theme.background }]}>
      <StatusBar style="auto" />
      <OnboardingBackdrop />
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
              key={question}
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
            <PrimaryButton
              label="Continue"
              onPress={handleContinue}
              loading={saving}
              disabled={saving || (question === 'username' && usernameStatus === 'checking')}
              style={authStyles.cta}
            />
            <View style={styles.noteRow}>
              <Ionicons
                name={isLast ? 'lock-closed-outline' : 'create-outline'}
                size={14}
                color={theme.textSecondary}
              />
              <ThemedText style={styles.note} themeColor="textSecondary">
                {isLast ? 'Your details are only used to find your community' : 'You can update these details later'}
              </ThemedText>
            </View>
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
    paddingTop: Spacing.five,
    paddingBottom: Spacing.four,
    gap: Spacing.three,
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
  },
  step: { gap: Spacing.four },
  hintRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginLeft: 2 },
  hint: { fontSize: 12, lineHeight: 16 },
  suggestions: { gap: Spacing.two },
  suggestionsLabel: { fontSize: 13, fontWeight: '600' },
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
  noteRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  note: { fontSize: 13, lineHeight: 18 },
});
