/**
 * Email verification screen — post-registration notice + deep-link handler.
 * diasporummobile://verify-email?token=… lands here via ?token param.
 */

import React, { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';

import {
  AuthHeading,
  AuthScreen,
  ErrorBanner,
} from '@/features/authentication/components/auth-screen';
import { StatusIllustration } from '@/features/authentication/components/status-illustration';
import { GlobePalette } from '@/constants/colors';
import { GlobeButton } from '@/features/globe/components/globe-controls';
import { GlobeText } from '@/features/globe/components/globe-text';
import { useGlobeTransition } from '@/features/globe/components/motion';
import { createAuthApi } from '@/features/authentication/services/auth-api';
import { createApiClient } from '@/core/api/api-client';
import { useAuth } from '@/core/auth/auth-provider';
import { ApiError } from '@/core/api/api-error';

const RESEND_COOLDOWN_S = 60;

export default function VerifyEmailScreen() {
  const auth = useAuth();
  const transition = useGlobeTransition();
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

  const toLogin = () => transition.leave(() => router.replace('/(auth)/login' as never));

  if (verifying) {
    return (
      <AuthScreen transition={transition}>
        <View accessible accessibilityRole="progressbar" accessibilityLabel="Confirming your verification link…">
          <GlobeText style={styles.waiting}>Confirming your verification link…</GlobeText>
        </View>
      </AuthScreen>
    );
  }

  if (verified) {
    return (
      <AuthScreen transition={transition}>
        <StatusIllustration icon="checkmark" tone="success" />
        <AuthHeading centered title="Email verified" subtitle="Your email is confirmed. You can log in now." />
        <GlobeButton label="Continue to log in" onPress={toLogin} />
      </AuthScreen>
    );
  }

  return (
    <AuthScreen transition={transition} onBack={toLogin}>
      <StatusIllustration icon="paper-plane-outline" tone={verifyError && token ? 'error' : 'brand'} />
      <AuthHeading
        centered
        title={verifyError && token ? 'Link not valid' : 'Check your email'}
        subtitle={`We sent a verification link${email ? ` to ${email}` : ''}. Open it on this phone to activate your account.`}
      />
      {verifyError ? <ErrorBanner message={verifyError} /> : null}
      {resent ? (
        <GlobeText style={styles.resent} accessibilityLiveRegion="polite">Verification email resent.</GlobeText>
      ) : null}
      <View>
        <GlobeButton label="I’ve verified — log in" onPress={toLogin} />
        {email ? (
          <GlobeButton
            label={cooldown > 0 ? `Resend email in ${cooldown}s` : 'Resend email'}
            onPress={() => void resend()}
            loading={sending}
            disabled={cooldown > 0}
            variant="plain"
          />
        ) : null}
      </View>
    </AuthScreen>
  );
}

const styles = StyleSheet.create({
  waiting: { fontSize: 16, lineHeight: 24, textAlign: 'center', color: GlobePalette.softText },
  resent: { fontSize: 14, lineHeight: 20, fontWeight: '600', textAlign: 'center', color: GlobePalette.success },
});
