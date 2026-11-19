/**
 * Welcome — the app's front door (unauthenticated).
 * Brand lockup, community artwork blended in with wave edges, headline,
 * primary "Create account" / "Log in" routes and one-tap social sign-in.
 */

import React, { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { useRouter } from 'expo-router';
import { Image } from 'expo-image';
import Svg, { Path } from 'react-native-svg';

import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';
import { PrimaryButton } from '@/shared/components/primary-button';
import { WaveEdge } from '@/shared/components/wave-edge';
import { BrandLogo } from '@/features/authentication/components/brand-logo';
import {
  authStyles,
  ErrorBanner,
} from '@/features/authentication/components/auth-screen';
import { SocialAuthButtons } from '@/features/authentication/components/social-auth-buttons';
import { useAuthFlow } from '@/features/authentication/hooks/use-auth-flow';
import { isAppleSignInAvailable } from '@/features/authentication/services/provider-signin';
import { Spacing } from '@/shared/theme/spacing';

const HERO = require('../../../assets/images/backgrounds/01_welcome_diaspora.png');

export default function WelcomeScreen() {
  const router = useRouter();
  const theme = useTheme();
  const { height } = useWindowDimensions();
  const { state, loginWithGoogle, loginWithApple, clearError } = useAuthFlow();
  const [appleAvailable, setAppleAvailable] = useState(false);

  useEffect(() => {
    void isAppleSignInAvailable().then(setAppleAvailable);
  }, []);

  const heroHeight = Math.min(Math.max(height * 0.36, 230), 360);

  return (
    <View style={[styles.root, { backgroundColor: theme.background }]}>
      <StatusBar style="auto" />
      <SafeAreaView style={styles.flex} edges={['top', 'bottom']}>
        <ScrollView
          contentContainerStyle={styles.scroll}
          showsVerticalScrollIndicator={false}
          bounces={false}>
          <View style={styles.logo}>
            <BrandLogo size="lg" />
          </View>

          <View style={[styles.hero, { height: heroHeight }]}>
            <Image
              source={HERO}
              style={StyleSheet.absoluteFill}
              contentFit="cover"
              contentPosition={{ top: '58%', left: '50%' }}
              accessibilityLabel="Friends from the diaspora smiling together"
            />
            <WaveEdge edge="top" color={theme.background} height={30} />
            <WaveEdge
              edge="bottom"
              color={theme.background}
              accent={theme.primarySurface}
              height={44}
            />
          </View>

          <View style={styles.content}>
            <View style={styles.copy}>
              <ThemedText style={styles.headline} accessibilityRole="header">
                Your world.{'\n'}Your people.
              </ThemedText>
              <Svg width={128} height={12} viewBox="0 0 128 12" style={styles.swoosh}>
                <Path
                  d="M3 9 C 40 2, 88 2, 125 6"
                  stroke={theme.primaryLight}
                  strokeWidth={4}
                  strokeLinecap="round"
                  fill="none"
                />
              </Svg>
              <ThemedText style={styles.subline} themeColor="textSecondary">
                Stay connected to your community, wherever life takes you.
              </ThemedText>
            </View>

            {state.error ? <ErrorBanner message={state.error} onDismiss={clearError} /> : null}

            <View style={styles.actions}>
              <PrimaryButton
                label="Create account"
                onPress={() => router.push('/(auth)/register' as never)}
                disabled={state.isLoading}
                style={authStyles.cta}
              />
              <PrimaryButton
                label="Log in"
                variant="secondary"
                onPress={() => router.push('/(auth)/login' as never)}
                disabled={state.isLoading}
                style={{ ...authStyles.cta, backgroundColor: theme.background, borderColor: theme.primary }}
              />
              <SocialAuthButtons
                compact
                appleAvailable={appleAvailable}
                onApple={() => void loginWithApple()}
                onGoogle={() => void loginWithGoogle()}
                disabled={state.isLoading}
              />
            </View>

            <ThemedText style={styles.legal} themeColor="textSecondary">
              By continuing, you agree to our{' '}
              <ThemedText style={[styles.legal, styles.legalLink, { color: theme.primary }]}>
                Terms of Service
              </ThemedText>{' '}
              and{' '}
              <ThemedText style={[styles.legal, styles.legalLink, { color: theme.primary }]}>
                Privacy Policy
              </ThemedText>
              .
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
  scroll: { flexGrow: 1, paddingBottom: Spacing.three },
  logo: { paddingTop: Spacing.three, paddingBottom: Spacing.two },
  hero: { width: '100%', overflow: 'hidden' },
  content: {
    flex: 1,
    paddingHorizontal: Spacing.four,
    gap: Spacing.four,
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
  },
  copy: { gap: Spacing.one },
  headline: { fontSize: 36, lineHeight: 40, fontWeight: '800', letterSpacing: -1 },
  swoosh: { marginTop: -2, marginLeft: 2 },
  subline: { fontSize: 16, lineHeight: 23, marginTop: Spacing.two },
  actions: { gap: Spacing.two + 4 },
  legal: { fontSize: 12, lineHeight: 18, textAlign: 'center' },
  legalLink: { fontWeight: '600' },
});
