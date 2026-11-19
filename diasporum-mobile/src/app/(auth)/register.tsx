/**
 * Create account — full name, email and password with a live requirement
 * checklist. On success the user is signed in straight away and lands in
 * onboarding (the name pre-fills their display name there). If automatic
 * sign-in is not possible, they are sent to Log in with the email filled.
 */

import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';

import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';
import { PrimaryButton } from '@/shared/components/primary-button';
import { AuthField, type AuthFieldHandle } from '@/features/authentication/components/auth-field';
import {
  AuthFooterLink,
  AuthHeading,
  AuthScreen,
  authStyles,
  ErrorBanner,
} from '@/features/authentication/components/auth-screen';
import { PasswordChecklist } from '@/features/authentication/components/password-checklist';
import {
  OrDivider,
  SocialAuthButtons,
} from '@/features/authentication/components/social-auth-buttons';
import { useAuthFlow } from '@/features/authentication/hooks/use-auth-flow';
import { isAppleSignInAvailable } from '@/features/authentication/services/provider-signin';
import {
  isPasswordAcceptable,
  isValidEmail,
} from '@/features/authentication/utils/password-rules';
import { rememberRegistrationName } from '@/features/onboarding/utils/pending-registration';
import { safeBack } from '@/core/navigation/safe-back';

export default function RegisterScreen() {
  const theme = useTheme();
  const router = useRouter();
  const { state, register, loginWithPassword, loginWithGoogle, loginWithApple, clearError } =
    useAuthFlow();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [touched, setTouched] = useState(false);
  const [appleAvailable, setAppleAvailable] = useState(false);
  const emailRef = useRef<AuthFieldHandle>(null);
  const passwordRef = useRef<AuthFieldHandle>(null);

  useEffect(() => {
    void isAppleSignInAvailable().then(setAppleAvailable);
  }, []);

  const errors = {
    name: !name.trim() ? 'Enter your name.' : name.trim().length > 80 ? 'Maximum 80 characters.' : null,
    email: !isValidEmail(email) ? 'Enter a valid email address.' : null,
    password: !isPasswordAcceptable(password) ? 'Your password needs all of the above.' : null,
  };
  const valid = !errors.name && !errors.email && !errors.password;

  const submit = async () => {
    setTouched(true);
    if (!valid || state.isLoading) return;
    if (!(await register(email, password))) return;
    rememberRegistrationName(name);
    // Signing in flips the auth state; the root guards route into onboarding.
    if (!(await loginWithPassword(email, password))) {
      router.replace({ pathname: '/(auth)/login', params: { email: email.trim() } } as never);
    }
  };

  return (
    <AuthScreen onBack={() => (router.canGoBack() ? safeBack() : router.replace('/(auth)/welcome' as never))}>
      <AuthHeading
        title="Create your account"
        subtitle="Join a thriving diaspora community and stay connected, supported and inspired."
      />

      {state.error ? <ErrorBanner message={state.error} onDismiss={clearError} /> : null}

      <View style={authStyles.form}>
        <AuthField
          label="Full name"
          icon="person-outline"
          value={name}
          onChangeText={setName}
          autoCapitalize="words"
          autoComplete="name"
          textContentType="name"
          maxLength={80}
          returnKeyType="next"
          onSubmitEditing={() => emailRef.current?.focus()}
          error={touched ? errors.name : null}
        />
        <AuthField
          ref={emailRef}
          label="Email address"
          icon="mail-outline"
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          autoComplete="email"
          keyboardType="email-address"
          textContentType="emailAddress"
          returnKeyType="next"
          onSubmitEditing={() => passwordRef.current?.focus()}
          error={touched ? errors.email : null}
        />
        <AuthField
          ref={passwordRef}
          label="Password"
          icon="lock-closed-outline"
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
        <PrimaryButton
          label="Create account"
          onPress={() => void submit()}
          loading={state.isLoading}
          disabled={state.isLoading}
          style={authStyles.cta}
        />
        <ThemedText style={styles.legal} themeColor="textSecondary">
          By creating an account, you agree to our{' '}
          <ThemedText style={[styles.legal, styles.legalLink, { color: theme.primary }]}>
            Terms of Service
          </ThemedText>{' '}
          and{' '}
          <ThemedText style={[styles.legal, styles.legalLink, { color: theme.primary }]}>
            Privacy Policy
          </ThemedText>
          .
        </ThemedText>
      </View>

      <OrDivider />

      <SocialAuthButtons
        appleAvailable={appleAvailable}
        onApple={() => void loginWithApple()}
        onGoogle={() => void loginWithGoogle()}
        disabled={state.isLoading}
      />

      <AuthFooterLink
        prompt="Already have an account?"
        action="Log in"
        onPress={() => router.replace('/(auth)/login' as never)}
      />
    </AuthScreen>
  );
}

const styles = StyleSheet.create({
  legal: { fontSize: 12, lineHeight: 18, textAlign: 'center' },
  legalLink: { fontWeight: '600' },
});
