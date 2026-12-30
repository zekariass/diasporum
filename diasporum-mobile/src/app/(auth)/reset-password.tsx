/**
 * Reset password — handles diasporummobile://reset-password?token=… deep link.
 * Consumes the single-use token against the backend; never logs it.
 */

import React, { useRef, useState } from 'react';
import { View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';

import { AuthField, type AuthFieldHandle } from '@/features/authentication/components/auth-field';
import {
  AuthFooterLink,
  AuthHeading,
  AuthScreen,
  ErrorBanner,
} from '@/features/authentication/components/auth-screen';
import { PasswordChecklist } from '@/features/authentication/components/password-checklist';
import { StatusIllustration } from '@/features/authentication/components/status-illustration';
import { GlobeButton, GlobeNote } from '@/features/globe/components/globe-controls';
import { useGlobeTransition } from '@/features/globe/components/motion';
import { createAuthApi } from '@/features/authentication/services/auth-api';
import { isPasswordAcceptable } from '@/features/authentication/utils/password-rules';
import { createApiClient } from '@/core/api/api-client';
import { useAuth } from '@/core/auth/auth-provider';
import { ApiError } from '@/core/api/api-error';

export default function ResetPasswordScreen() {
  const auth = useAuth();
  const transition = useGlobeTransition();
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
  const toLogin = () => transition.leave(() => router.replace('/(auth)/login' as never));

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
      <AuthScreen transition={transition} onBack={toLogin}>
        <StatusIllustration icon="link-outline" tone="error" />
        <AuthHeading
          centered
          title="This link is incomplete"
          subtitle="It's missing its reset token. Open the link from your email on this device, or request a new one."
        />
        <GlobeButton
          label="Request a new link"
          onPress={() => transition.leave(() => router.replace('/(auth)/forgot-password' as never))}
        />
        <AuthFooterLink prompt="Remembered it?" action="Log in" onPress={toLogin} />
      </AuthScreen>
    );
  }

  return (
    <AuthScreen transition={transition} onBack={toLogin}>
      <AuthHeading
        title="Choose a new password"
        subtitle="Make it something you haven't used here before."
      />
      {error ? <ErrorBanner message={error} onDismiss={() => setError(null)} /> : null}
      <AuthField
        label="New password"
        password
        value={password}
        onChangeText={setPassword}
        autoComplete="new-password"
        textContentType="newPassword"
        maxLength={128}
        returnKeyType="next"
        submitBehavior="submit"
        onSubmitEditing={() => confirmRef.current?.focus()}
        hint={<PasswordChecklist password={password} showUnmet={touched} />}
      />
      <AuthField
        ref={confirmRef}
        label="Confirm new password"
        password
        value={confirm}
        onChangeText={setConfirm}
        maxLength={128}
        returnKeyType="go"
        onSubmitEditing={() => void submit()}
        error={touched && mismatch ? 'Passwords do not match.' : null}
      />
      <View>
        <GlobeButton label="Reset password" onPress={() => void submit()} loading={loading} />
        <GlobeNote>Resetting signs you out on all other devices.</GlobeNote>
      </View>
      <AuthFooterLink prompt="Remembered it?" action="Log in" onPress={toLogin} />
    </AuthScreen>
  );
}
