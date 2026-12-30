/**
 * Create account — email and password with a live requirement checklist, or
 * Google / Apple (iOS). The address has to be verified before the account can
 * sign in; the name is asked once, in onboarding.
 */

import React, { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';

import { t } from '@/core/i18n';
import { AuthField, type AuthFieldHandle } from '@/features/authentication/components/auth-field';
import {
  AuthFooterLink,
  AuthHeading,
  AuthScreen,
  ErrorBanner,
  LegalNote,
} from '@/features/authentication/components/auth-screen';
import { PasswordChecklist } from '@/features/authentication/components/password-checklist';
import {
  OrDivider,
  SocialAuthButtons,
} from '@/features/authentication/components/social-auth-buttons';
import { useAuthFlow } from '@/features/authentication/hooks/use-auth-flow';
import { GlobeButton } from '@/features/globe/components/globe-controls';
import { useGlobeTransition } from '@/features/globe/components/motion';
import { isAppleSignInAvailable } from '@/features/authentication/services/provider-signin';
import {
  isPasswordAcceptable,
  isValidEmail,
} from '@/features/authentication/utils/password-rules';

export default function RegisterScreen() {
  const router = useRouter();
  const transition = useGlobeTransition();
  const { state, register, loginWithGoogle, loginWithApple, clearError } = useAuthFlow();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [touched, setTouched] = useState(false);
  const [appleAvailable, setAppleAvailable] = useState(false);
  const passwordRef = useRef<AuthFieldHandle>(null);

  useEffect(() => {
    void isAppleSignInAvailable().then(setAppleAvailable);
  }, []);

  const errors = {
    email: !isValidEmail(email) ? t('auth.invalidEmail') : null,
    password: !isPasswordAcceptable(password) ? t('auth.passwordIncomplete') : null,
  };
  const valid = !errors.email && !errors.password;

  const submit = async () => {
    setTouched(true);
    if (!valid || state.isLoading) return;
    const outcome = await register(email, password);
    if (!outcome) return;
    // Signed straight in (verification off): the auth gate moves on to onboarding.
    if (outcome === 'signed-in') return;
    // Otherwise the account can sign in once the emailed link is confirmed.
    transition.leave(() =>
      router.replace({ pathname: '/(auth)/verify-email', params: { email: email.trim() } } as never),
    );
  };

  const goBack = () =>
    transition.leave(() =>
      router.canGoBack() ? router.back() : router.replace('/(auth)/welcome' as never));

  return (
    <AuthScreen transition={transition} onBack={goBack}>
      <AuthHeading
        title={t('auth.registerTitle')}
        subtitle={t('auth.registerSubtitle')}
      />
      {state.error ? <ErrorBanner message={state.error} onDismiss={clearError} /> : null}
      <AuthField
        label={t('auth.email')}
        value={email}
        onChangeText={setEmail}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="email"
        keyboardType="email-address"
        textContentType="emailAddress"
        returnKeyType="next"
        submitBehavior="submit"
        onSubmitEditing={() => passwordRef.current?.focus()}
        error={touched ? errors.email : null}
      />
      <AuthField
        ref={passwordRef}
        label={t('auth.password')}
        password
        value={password}
        onChangeText={setPassword}
        autoComplete="new-password"
        textContentType="newPassword"
        maxLength={128}
        returnKeyType="go"
        onSubmitEditing={() => void submit()}
        hint={<PasswordChecklist password={password} showUnmet={touched} />}
      />
      <GlobeButton label={t('auth.createAccount')} onPress={() => void submit()} loading={state.isLoading} />
      <OrDivider />
      <SocialAuthButtons
        appleAvailable={appleAvailable}
        onApple={() => void loginWithApple()}
        onGoogle={() => void loginWithGoogle()}
        disabled={state.isLoading}
      />
      <View>
        <AuthFooterLink
          prompt={t('auth.haveAccount')}
          action={t('auth.logIn')}
          onPress={() => transition.leave(() => router.replace('/(auth)/login' as never))}
        />
        <LegalNote />
      </View>
    </AuthScreen>
  );
}
