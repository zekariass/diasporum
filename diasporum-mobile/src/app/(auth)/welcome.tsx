/**
 * Welcome — the app's front door (unauthenticated): example communities around
 * the mark, a headline, and the ways in.
 */

import React, { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { useRouter } from 'expo-router';

import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';
import { PrimaryButton } from '@/shared/components/primary-button';
import {
  AuthFooterLink,
  authStyles,
  ErrorBanner,
} from '@/features/authentication/components/auth-screen';
import {
  CommunityOrbit,
  ORBIT_HEIGHT,
  ORBIT_WIDTH,
} from '@/features/authentication/components/community-orbit';
import { SocialAuthButtons } from '@/features/authentication/components/social-auth-buttons';
import { useAuthFlow } from '@/features/authentication/hooks/use-auth-flow';
import { isAppleSignInAvailable } from '@/features/authentication/services/provider-signin';
import { Spacing } from '@/shared/theme/spacing';

/** Height the text and buttons below the artwork need. */
const BELOW_ARTWORK = 430;

export default function WelcomeScreen() {
  const router = useRouter();
  const theme = useTheme();
  const { width, height } = useWindowDimensions();
  const { state, loginWithGoogle, loginWithApple, clearError } = useAuthFlow();
  const [appleAvailable, setAppleAvailable] = useState(false);

  useEffect(() => {
    void isAppleSignInAvailable().then(setAppleAvailable);
  }, []);

  // Shrinks the artwork on short or narrow screens so the buttons stay in view.
  const scale = Math.max(0.6, Math.min(1.1, width / ORBIT_WIDTH, (height - BELOW_ARTWORK) / ORBIT_HEIGHT));

  return (
    <View style={[styles.root, { backgroundColor: theme.canvas }]}>
      <StatusBar style="auto" />
      <SafeAreaView style={styles.flex} edges={['top', 'bottom']}>
        <ScrollView
          contentContainerStyle={styles.scroll}
          showsVerticalScrollIndicator={false}
          bounces={false}>
          <View style={styles.artwork}>
            <CommunityOrbit scale={scale} />
          </View>

          <View style={styles.content}>
            <View style={styles.copy}>
              <ThemedText style={styles.headline} accessibilityRole="header">
                Find your people,{'\n'}wherever you are.
              </ThemedText>
              <ThemedText style={styles.subline} themeColor="textSecondary">
                Join the community from your country, where you live now.
              </ThemedText>
            </View>

            {state.error ? <ErrorBanner message={state.error} onDismiss={clearError} /> : null}

            <View style={styles.actions}>
              <PrimaryButton
                label="Sign up with email"
                onPress={() => router.push('/(auth)/register' as never)}
                disabled={state.isLoading}
                style={authStyles.cta}
              />
              <SocialAuthButtons
                compact
                appleAvailable={appleAvailable}
                onApple={() => void loginWithApple()}
                onGoogle={() => void loginWithGoogle()}
                disabled={state.isLoading}
              />
              <AuthFooterLink
                prompt="Already have an account?"
                action="Log in"
                onPress={() => router.push('/(auth)/login' as never)}
              />
            </View>

            <ThemedText style={styles.legal} themeColor="textTertiary">
              By continuing you agree to our{' '}
              <ThemedText style={styles.legalName} themeColor="textSecondary">Terms of Service</ThemedText>
              {' '}and{' '}
              <ThemedText style={styles.legalName} themeColor="textSecondary">Privacy Policy</ThemedText>.
            </ThemedText>
          </View>
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  scroll: { flexGrow: 1, paddingBottom: Spacing.two },
  artwork: { flexGrow: 1, justifyContent: 'center', overflow: 'visible' },
  content: {
    paddingHorizontal: Spacing.four,
    gap: Spacing.three,
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
  },
  copy: { gap: Spacing.two },
  headline: { fontSize: 32, lineHeight: 38, fontWeight: '800', letterSpacing: -1 },
  subline: { fontSize: 15, lineHeight: 22 },
  actions: { gap: Spacing.two + 4 },
  legal: { fontSize: 11, lineHeight: 16, textAlign: 'center' },
  legalName: { fontSize: 11, lineHeight: 16, fontWeight: '600' },
});
