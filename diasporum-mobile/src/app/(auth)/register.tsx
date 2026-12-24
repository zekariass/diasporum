/**
 * Create account — email and password with a live requirement checklist, or
 * Google / Apple (iOS). The address has to be verified before the account can
 * sign in; the name is asked once, in onboarding.
 */

import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';

import { ThemedText } from '@/components/themed-text';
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
import { safeBack } from '@/core/navigation/safe-back';
import { Spacing } from '@/shared/theme/spacing';

export default function RegisterScreen() {
  const router = useRouter();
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
    email: !isValidEmail(email) ? 'Enter a valid email address.' : null,
    password: !isPasswordAcceptable(password) ? 'Your password needs all of the above.' : null,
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
    router.replace({ pathname: '/(auth)/verify-email', params: { email: email.trim() } } as never);
  };

  return (
    <AuthScreen onBack={() => (router.canGoBack() ? safeBack() : router.replace('/(auth)/welcome' as never))}>
      <AuthHeading
        title="Create your account"
        subtitle="Then three quick steps to your community."
      />

      {state.error ? <ErrorBanner message={state.error} onDismiss={clearError} /> : null}

      <View style={styles.form}>
        <AuthField
          label="Email"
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
      </View>

      <OrDivider />

      <SocialAuthButtons
        compact
        appleAvailable={appleAvailable}
        onApple={() => void loginWithApple()}
        onGoogle={() => void loginWithGoogle()}
        disabled={state.isLoading}
      />

      <View style={styles.footer}>
        <AuthFooterLink
          prompt="Already have an account?"
          action="Log in"
          onPress={() => router.replace('/(auth)/login' as never)}
        />
        <ThemedText style={styles.legal} themeColor="textTertiary">
          By continuing you agree to our{' '}
          <ThemedText style={styles.legalName} themeColor="textSecondary">Terms of Service</ThemedText>
          {' '}and{' '}
          <ThemedText style={styles.legalName} themeColor="textSecondary">Privacy Policy</ThemedText>.
        </ThemedText>
      </View>
    </AuthScreen>
  );
}

const styles = StyleSheet.create({
  form: { gap: Spacing.three },
  // Log-in link and legal line sit together at the bottom of the screen.
  footer: { marginTop: 'auto', gap: Spacing.two },
  legal: { fontSize: 12, lineHeight: 18, textAlign: 'center' },
  legalName: { fontSize: 12, lineHeight: 18, fontWeight: '600' },
});
