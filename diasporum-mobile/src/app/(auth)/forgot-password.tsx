/**
 * Forgot password — sends a reset link. The backend always returns 204, so
 * the UI never reveals whether the email is registered.
 */

import React, { useState } from 'react';
import { useRouter } from 'expo-router';

import { AuthField } from '@/features/authentication/components/auth-field';
import {
  AuthFooterLink,
  AuthHeading,
  AuthScreen,
  ErrorBanner,
} from '@/features/authentication/components/auth-screen';
import { StatusIllustration } from '@/features/authentication/components/status-illustration';
import { GlobeButton } from '@/features/globe/components/globe-controls';
import { useGlobeTransition } from '@/features/globe/components/motion';
import { createAuthApi } from '@/features/authentication/services/auth-api';
import { isValidEmail } from '@/features/authentication/utils/password-rules';
import { createApiClient } from '@/core/api/api-client';
import { useAuth } from '@/core/auth/auth-provider';
import { ApiError } from '@/core/api/api-error';
import { t } from '@/core/i18n';

export default function ForgotPasswordScreen() {
  const router = useRouter();
  const transition = useGlobeTransition();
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
      setError(ApiError.isApiError(e) ? e.userMessage : t('auth.requestFailed'));
    } finally {
      setLoading(false);
    }
  };

  const toLogin = () => transition.leave(() => router.replace('/(auth)/login' as never));
  const goBack = () =>
    router.canGoBack() ? transition.leave(() => router.back()) : toLogin();

  return (
    <AuthScreen transition={transition} onBack={goBack}>
      {sent ? <StatusIllustration icon="mail-unread-outline" /> : null}
      {sent ? (
        <AuthHeading
          centered
          title={t('auth.checkInbox')}
          subtitle={t('auth.resetSent', { email: email.trim() })}
        />
      ) : (
        <AuthHeading
          title={t('auth.forgotTitle')}
          subtitle={t('auth.forgotSubtitle')}
        />
      )}
      {error ? <ErrorBanner message={error} onDismiss={() => setError(null)} /> : null}
      {sent ? null : (
        <AuthField
          label={t('auth.emailAddress')}
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="email-address"
          autoComplete="email"
          textContentType="emailAddress"
          returnKeyType="send"
          onSubmitEditing={() => void submit()}
        />
      )}
      {sent ? (
        <GlobeButton label={t('auth.backToLogin')} onPress={toLogin} />
      ) : (
        <GlobeButton
          label={t('auth.sendResetLink')}
          onPress={() => void submit()}
          loading={loading}
          disabled={!isValidEmail(email)}
        />
      )}
      {sent ? null : <AuthFooterLink prompt={t('auth.rememberedIt')} action={t('auth.logIn')} onPress={toLogin} />}
    </AuthScreen>
  );
}
