/**
 * Reset password — handles diasporummobile://reset-password?token=… deep link.
 * Consumes the single-use token against the backend; never logs it.
 */

import React, { useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';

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
import { StatusIllustration } from '@/features/authentication/components/status-illustration';
import { createAuthApi } from '@/features/authentication/services/auth-api';
import { isPasswordAcceptable } from '@/features/authentication/utils/password-rules';
import { createApiClient } from '@/core/api/api-client';
import { useAuth } from '@/core/auth/auth-provider';
import { ApiError } from '@/core/api/api-error';

export default function ResetPasswordScreen() {
  const auth = useAuth();
  const api = React.useMemo(() => createAuthApi(createApiClient({ authContext: auth })), [auth]);
  const { token } = useLocalSearchParams<{ token?: string }>();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);
  const confirmRef = useRef<AuthFieldHandle>(null);

  const mismatch = confirm !== password;
  const valid = !!token && isPasswordAcceptable(password) && !mismatch;
  const toLogin = () => router.replace('/(auth)/login' as never);

  const submit = async () => {
    setTouched(true);
    if (!valid || !token || loading) return;
    setLoading(true);
    setError(null);
    try {
      await api.resetPassword(token, password);
      toLogin();
    } catch (e) {
      setError(
        ApiError.isApiError(e) && e.httpStatus === 400
          ? 'This reset link is invalid, expired or already used. Request a new one.'
          : 'Reset failed. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  if (!token) {
    return (
      <AuthScreen onBack={toLogin}>
        <StatusIllustration icon="link-outline" tone="error" />
        <AuthHeading
          title="This link is incomplete"
          subtitle="It's missing its reset token. Open the link from your email on this device, or request a new one."
        />
        <PrimaryButton
          label="Request a new link"
          onPress={() => router.replace('/(auth)/forgot-password' as never)}
          style={authStyles.cta}
        />
        <AuthFooterLink prompt="Remembered it?" action="Log in" onPress={toLogin} />
      </AuthScreen>
    );
  }

  return (
    <AuthScreen onBack={toLogin}>
      <AuthHeading
        title="Choose a new password"
        subtitle="Make it something you haven't used here before."
      />
      {error ? <ErrorBanner message={error} onDismiss={() => setError(null)} /> : null}
      <View style={authStyles.form}>
        <AuthField
          label="New password"
          icon="lock-closed-outline"
          password
          value={password}
          onChangeText={setPassword}
          autoComplete="new-password"
          textContentType="newPassword"
          maxLength={128}
          returnKeyType="next"
          onSubmitEditing={() => confirmRef.current?.focus()}
          hint={<PasswordChecklist password={password} showUnmet={touched} />}
        />
        <AuthField
          ref={confirmRef}
          label="Confirm new password"
          icon="lock-closed-outline"
          password
          value={confirm}
          onChangeText={setConfirm}
          maxLength={128}
          returnKeyType="go"
          onSubmitEditing={() => void submit()}
          error={touched && mismatch ? 'Passwords do not match.' : null}
        />
        <PrimaryButton
          label="Reset password"
          onPress={() => void submit()}
          loading={loading}
          disabled={loading}
          style={authStyles.cta}
        />
        <ThemedText style={styles.note} themeColor="textSecondary">
          Resetting signs you out on all other devices.
        </ThemedText>
      </View>
      <AuthFooterLink prompt="Remembered it?" action="Log in" onPress={toLogin} />
    </AuthScreen>
  );
}

const styles = StyleSheet.create({
  note: { fontSize: 12, lineHeight: 16, textAlign: 'center' },
});
