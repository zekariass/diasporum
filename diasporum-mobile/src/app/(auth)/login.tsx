/**
 * Login — brand tile and heading, email + password sign-in, then Google and
 * Apple (iOS) side by side, with the sign-up link pinned to the bottom.
 */

import React, { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as Device from 'expo-device';

import { ThemedText } from '@/components/themed-text';
import { PrimaryButton } from '@/shared/components/primary-button';
import { AuthField, type AuthFieldHandle } from '@/features/authentication/components/auth-field';
import {
  AuthFooterLink,
  AuthHeading,
  AuthScreen,
  authStyles,
  BrandTile,
  ErrorBanner,
} from '@/features/authentication/components/auth-screen';
import {
  OrDivider,
  SocialAuthButtons,
} from '@/features/authentication/components/social-auth-buttons';
import { useAuthFlow } from '@/features/authentication/hooks/use-auth-flow';
import { isAppleSignInAvailable } from '@/features/authentication/services/provider-signin';
import { isValidEmail } from '@/features/authentication/utils/password-rules';
import { safeBack } from '@/core/navigation/safe-back';
import { Spacing } from '@/shared/theme/spacing';

export default function LoginScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ email?: string }>();
  const { state, loginWithPassword, loginWithGoogle, loginWithApple, clearError } =
    useAuthFlow();
  const [email, setEmail] = useState(params.email ?? '');
  const [password, setPassword] = useState('');
  const [appleAvailable, setAppleAvailable] = useState(false);
  const passwordRef = useRef<AuthFieldHandle>(null);

  useEffect(() => {
    void isAppleSignInAvailable().then(setAppleAvailable);
  }, []);

  // An unverified account is sent to the verification screen, where the link can be resent.
  useEffect(() => {
    if (state.errorCode === 'EMAIL_NOT_VERIFIED') {
      router.push({ pathname: '/(auth)/verify-email', params: { email: email.trim() } } as never);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.errorCode]);

  const valid = isValidEmail(email) && password.length > 0;
  const submit = () => {
    if (valid && !state.isLoading) void loginWithPassword(email, password);
  };

  return (
    <AuthScreen onBack={() => (router.canGoBack() ? safeBack() : router.replace('/(auth)/welcome' as never))}>
      <View style={styles.heading}>
        <BrandTile />
        <AuthHeading title="Welcome back" subtitle="Log in to catch up with your community." />
      </View>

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
        />
        <AuthField
          ref={passwordRef}
          label="Password"
          password
          value={password}
          onChangeText={setPassword}
          autoComplete="current-password"
          textContentType="password"
          returnKeyType="go"
          onSubmitEditing={submit}
        />
        <Pressable
          onPress={() => router.push('/(auth)/forgot-password' as never)}
          accessibilityRole="link"
          hitSlop={8}
          style={styles.forgot}>
          <ThemedText style={styles.forgotText} themeColor="textBrand">
            Forgot password?
          </ThemedText>
        </Pressable>
        <PrimaryButton
          label="Log in"
          onPress={submit}
          loading={state.isLoading}
          disabled={!valid || state.isLoading}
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

      <AuthFooterLink
        prompt="New here?"
        action="Create an account"
        onPress={() => router.replace('/(auth)/register' as never)}
      />

      {/* Only an emulator reaches the dev machine through 10.0.2.2; on a real
          phone the hint is wrong (it uses adb reverse or the LAN address). */}
      {__DEV__ && Platform.OS === 'android' && !Device.isDevice ? (
        <ThemedText style={styles.devNote} themeColor="textSecondary">
          Android emulator: use 10.0.2.2 for the backend host.
        </ThemedText>
      ) : null}
    </AuthScreen>
  );
}

const styles = StyleSheet.create({
  heading: { gap: Spacing.four },
  form: { gap: Spacing.three },
  forgot: { alignSelf: 'flex-end', marginTop: -Spacing.one },
  forgotText: { fontSize: 13, fontWeight: '600' },
  devNote: { fontSize: 11, fontStyle: 'italic', textAlign: 'center' },
});
