/**
 * Forgot password — sends a reset link. The backend always returns 204, so
 * the UI never reveals whether the email is registered.
 */

import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';

import { PrimaryButton } from '@/shared/components/primary-button';
import { AuthField } from '@/features/authentication/components/auth-field';
import {
  AuthFooterLink,
  AuthHeading,
  AuthScreen,
  authStyles,
  ErrorBanner,
} from '@/features/authentication/components/auth-screen';
import { StatusIllustration } from '@/features/authentication/components/status-illustration';
import { createAuthApi } from '@/features/authentication/services/auth-api';
import { isValidEmail } from '@/features/authentication/utils/password-rules';
import { createApiClient } from '@/core/api/api-client';
import { useAuth } from '@/core/auth/auth-provider';
import { ApiError } from '@/core/api/api-error';
import { safeBack } from '@/core/navigation/safe-back';

export default function ForgotPasswordScreen() {
  const router = useRouter();
  const auth = useAuth();
  const api = React.useMemo(() => createAuthApi(createApiClient({ authContext: auth })), [auth]);
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    if (!isValidEmail(email) || loading) return;
    setLoading(true);
    setError(null);
    try {
      await api.forgotPassword(email.trim());
      setSent(true); // generic success — no account-existence leak
    } catch (e) {
      setError(ApiError.isApiError(e) ? e.userMessage : 'Request failed. Try again.');
    } finally {
      setLoading(false);
    }
  };

  const backToLogin = () => router.replace('/(auth)/login' as never);

  return (
    <AuthScreen onBack={() => (router.canGoBack() ? safeBack() : backToLogin())}>
      {sent ? (
        <View style={styles.sent}>
          <StatusIllustration icon="mail-unread-outline" />
          <AuthHeading
            title="Check your inbox"
            subtitle={`If an account exists for ${email.trim()}, a reset link is on its way. Open it on this device.`}
          />
          <PrimaryButton label="Back to log in" onPress={backToLogin} style={authStyles.cta} />
        </View>
      ) : (
        <>
          <AuthHeading
            title="Forgot your password?"
            subtitle="Enter the email you signed up with and we'll send you a link to reset it."
          />
          {error ? <ErrorBanner message={error} onDismiss={() => setError(null)} /> : null}
          <View style={authStyles.form}>
            <AuthField
              label="Email address"
              icon="mail-outline"
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              keyboardType="email-address"
              autoComplete="email"
              textContentType="emailAddress"
              returnKeyType="send"
              onSubmitEditing={() => void submit()}
            />
            <PrimaryButton
              label="Send reset link"
              onPress={() => void submit()}
              loading={loading}
              disabled={!isValidEmail(email) || loading}
              style={authStyles.cta}
            />
          </View>
          <AuthFooterLink prompt="Remembered it?" action="Log in" onPress={backToLogin} />
        </>
      )}
    </AuthScreen>
  );
}

const styles = StyleSheet.create({
  sent: { gap: 24 },
});
