/**
 * Login — email and password, then Apple (iOS) and Google side by side, with
 * the sign-up link at the bottom.
 */

import React, { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as Device from 'expo-device';

import { t } from '@/core/i18n';
import { AuthField, type AuthFieldHandle } from '@/features/authentication/components/auth-field';
import {
  AuthFooterLink,
  AuthHeading,
  AuthScreen,
  ErrorBanner,
} from '@/features/authentication/components/auth-screen';
import {
  OrDivider,
  SocialAuthButtons,
} from '@/features/authentication/components/social-auth-buttons';
import { useAuthFlow } from '@/features/authentication/hooks/use-auth-flow';
import { GlobeButton, GlobeNote } from '@/features/globe/components/globe-controls';
import { GlobeText } from '@/features/globe/components/globe-text';
import { useGlobeTransition } from '@/features/globe/components/motion';
import { isAppleSignInAvailable } from '@/features/authentication/services/provider-signin';
import { isValidEmail } from '@/features/authentication/utils/password-rules';

export default function LoginScreen() {
  const router = useRouter();
  const transition = useGlobeTransition();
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
      transition.leave(() =>
        router.push({ pathname: '/(auth)/verify-email', params: { email: email.trim() } } as never),
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.errorCode]);

  const valid = isValidEmail(email) && password.length > 0;
  const submit = () => {
    if (valid && !state.isLoading) void loginWithPassword(email, password);
  };

  const goBack = () =>
    transition.leave(() =>
      router.canGoBack() ? router.back() : router.replace('/(auth)/welcome' as never));

  return (
    <AuthScreen transition={transition} onBack={goBack}>
      <AuthHeading title={t('auth.loginTitle')} subtitle={t('auth.loginSubtitle')} />
      {state.error ? <ErrorBanner message={state.error} onDismiss={clearError} /> : null}
      <AuthField
        label={t('auth.email')}
        value={email}
        onChangeText={setEmail}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="email"
        keyboardType="email-address"
        textContentType="emailAddress"
        returnKeyType="next"
        submitBehavior="submit"
        onSubmitEditing={() => passwordRef.current?.focus()}
      />
      <View>
        <AuthField
          ref={passwordRef}
          label={t('auth.password')}
          password
          value={password}
          onChangeText={setPassword}
          autoComplete="current-password"
          textContentType="password"
          returnKeyType="go"
          onSubmitEditing={submit}
        />
        <Pressable
          onPress={() => transition.leave(() => router.push('/(auth)/forgot-password' as never))}
          accessibilityRole="link"
          style={({ pressed }) => [styles.forgot, pressed && styles.pressed]}>
          <GlobeText style={styles.forgotText}>{t('auth.forgotPasswordLink')}</GlobeText>
        </Pressable>
      </View>
      <GlobeButton label={t('auth.logIn')} onPress={submit} loading={state.isLoading} disabled={!valid} />
      <OrDivider />
      <SocialAuthButtons
        appleAvailable={appleAvailable}
        onApple={() => void loginWithApple()}
        onGoogle={() => void loginWithGoogle()}
        disabled={state.isLoading}
      />
      <AuthFooterLink
        prompt={t('auth.newHere')}
        action={t('auth.createAnAccount')}
        onPress={() => transition.leave(() => router.replace('/(auth)/register' as never))}
      />

      {/* Only an emulator reaches the dev machine through 10.0.2.2; on a real
          phone the hint is wrong (it uses adb reverse or the LAN address). */}
      {__DEV__ && Platform.OS === 'android' && !Device.isDevice ? (
        <GlobeNote>Android emulator: use 10.0.2.2 for the backend host.</GlobeNote>
      ) : null}
    </AuthScreen>
  );
}

const styles = StyleSheet.create({
  forgot: { alignSelf: 'flex-end', height: 40, justifyContent: 'center', marginBottom: -10 },
  forgotText: { fontSize: 14, lineHeight: 20, fontWeight: '600' },
  pressed: { opacity: 0.6 },
});
