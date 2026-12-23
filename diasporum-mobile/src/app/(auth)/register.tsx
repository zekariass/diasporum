/**
 * Create account — email and password with a live requirement checklist. The
 * address has to be verified before the account can sign in; the name is asked
 * once, in onboarding. Google and Apple sign-up live on the welcome screen.
 */

import React, { useRef, useState } from 'react';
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
import { useAuthFlow } from '@/features/authentication/hooks/use-auth-flow';
import {
  isPasswordAcceptable,
  isValidEmail,
} from '@/features/authentication/utils/password-rules';
import { safeBack } from '@/core/navigation/safe-back';

export default function RegisterScreen() {
  const router = useRouter();
  const { state, register, clearError } = useAuthFlow();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [touched, setTouched] = useState(false);
  const passwordRef = useRef<AuthFieldHandle>(null);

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

      <View style={authStyles.form}>
        <AuthField
          label="Email address"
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
        <ThemedText style={styles.legal} themeColor="textTertiary">
          By creating an account you agree to our{' '}
          <ThemedText style={styles.legalName} themeColor="textSecondary">Terms of Service</ThemedText>
          {' '}and{' '}
          <ThemedText style={styles.legalName} themeColor="textSecondary">Privacy Policy</ThemedText>.
        </ThemedText>
      </View>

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
  legalName: { fontSize: 12, lineHeight: 18, fontWeight: '600' },
});
