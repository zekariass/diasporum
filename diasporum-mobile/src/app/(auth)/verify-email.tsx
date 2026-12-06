/**
 * Email verification screen — post-registration notice + deep-link handler.
 * diasporummobile://verify-email?token=… lands here via ?token param.
 */

import React, { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';

import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';
import { PrimaryButton } from '@/shared/components/primary-button';
import {
  AuthHeading,
  AuthScreen,
  authStyles,
  ErrorBanner,
} from '@/features/authentication/components/auth-screen';
import { StatusIllustration } from '@/features/authentication/components/status-illustration';
import { createAuthApi } from '@/features/authentication/services/auth-api';
import { createApiClient } from '@/core/api/api-client';
import { useAuth } from '@/core/auth/auth-provider';
import { ApiError } from '@/core/api/api-error';

const RESEND_COOLDOWN_S = 60;

export default function VerifyEmailScreen() {
  const theme = useTheme();
  const auth = useAuth();
  const { email, token } = useLocalSearchParams<{ email?: string; token?: string }>();
  const api = React.useMemo(() => createAuthApi(createApiClient({ authContext: auth })), [auth]);

  const [verifying, setVerifying] = useState(Boolean(token));
  const [verified, setVerified] = useState(false);
  const [verifyError, setVerifyError] = useState<string | null>(null);
  const [resent, setResent] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [sending, setSending] = useState(false);

  // Deep-link verification: consume ?token= once.
  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    (async () => {
      try {
        await api.verifyEmail(token);
        if (!cancelled) setVerified(true);
      } catch (e) {
        if (!cancelled) {
          setVerifyError(
            ApiError.isApiError(e)
              ? 'This verification link is invalid or has expired.'
              : 'Verification failed. Please try again.');
        }
      } finally {
        if (!cancelled) setVerifying(false);
      }
    })();
    return () => { cancelled = true; };
  }, [token, api]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setInterval(() => setCooldown((c) => c - 1), 1000);
    return () => clearInterval(t);
  }, [cooldown]);

  const resend = async () => {
    if (!email || sending || cooldown > 0) return;
    setSending(true);
    try {
      await api.resendVerification(email);
      setResent(true);
      setCooldown(RESEND_COOLDOWN_S);
    } catch {
      // Endpoint is always-204 by design; only network errors reach here.
      setVerifyError('Could not resend right now. Please try again shortly.');
    } finally {
      setSending(false);
    }
  };

  const toLogin = () => router.replace('/(auth)/login' as never);

  if (verifying) {
    return (
      <AuthScreen>
        <View style={styles.center}>
          <ActivityIndicator size="large" color={theme.primary} />
          <ThemedText style={styles.centerText} themeColor="textSecondary">
            Confirming your verification link…
          </ThemedText>
        </View>
      </AuthScreen>
    );
  }

  if (verified) {
    return (
      <AuthScreen>
        <StatusIllustration icon="checkmark" tone="success" />
        <AuthHeading centered title="Email verified" subtitle="Your email is confirmed. You can log in now." />
        <PrimaryButton label="Continue to log in" onPress={toLogin} style={authStyles.cta} />
      </AuthScreen>
    );
  }

  return (
    <AuthScreen onBack={toLogin}>
      <StatusIllustration icon="paper-plane-outline" tone={verifyError && token ? 'error' : 'brand'} />
      <AuthHeading
        centered
        title={verifyError && token ? 'Link not valid' : 'Check your email'}
        subtitle={`We sent a verification link${email ? ` to ${email}` : ''}. Open it on this phone to activate your account.`}
      />
      {verifyError ? <ErrorBanner message={verifyError} /> : null}
      {resent ? (
        <ThemedText style={[styles.resent, { color: theme.success }]}>
          Verification email resent.
        </ThemedText>
      ) : null}
      <View style={styles.actions}>
        <PrimaryButton label="I’ve verified — log in" onPress={toLogin} style={authStyles.cta} />
        {email ? (
          <PrimaryButton
            label={cooldown > 0 ? `Resend email in ${cooldown}s` : 'Resend email'}
            onPress={() => void resend()}
            loading={sending}
            disabled={cooldown > 0 || sending}
            variant="ghost"
            style={authStyles.cta}
          />
        ) : null}
      </View>
    </AuthScreen>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16, paddingVertical: 64 },
  centerText: { fontSize: 15, textAlign: 'center' },
  resent: { fontSize: 14, fontWeight: '600', textAlign: 'center' },
  actions: { marginTop: 'auto', gap: 8 },
});
