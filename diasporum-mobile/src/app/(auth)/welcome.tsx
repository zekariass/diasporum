/**
 * Welcome — the app's front door (unauthenticated): the globe flies between
 * example communities above a headline and the ways in.
 */

import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useReducedMotion } from 'react-native-reanimated';

import { GlobePalette } from '@/constants/colors';
import { AuthFooterLink, ErrorBanner, LegalNote } from '@/features/authentication/components/auth-screen';
import { SocialAuthButtons } from '@/features/authentication/components/social-auth-buttons';
import { useAuthFlow } from '@/features/authentication/hooks/use-auth-flow';
import { isAppleSignInAvailable } from '@/features/authentication/services/provider-signin';
import { GlobeButton, globeTextStyles } from '@/features/globe/components/globe-controls';
import { GlobeBlock, GlobeScreen } from '@/features/globe/components/globe-screen';
import { GlobeText } from '@/features/globe/components/globe-text';
import { Rise, useGlobeTransition } from '@/features/globe/components/motion';
import { useGlobeStage } from '@/features/globe/globe-stage';
import { useGlobeFrame } from '@/features/globe/hooks/use-globe-frame';
import { welcomeLayout } from '@/features/globe/layout';
import { CORRIDORS, type GlobeScene } from '@/features/globe/scenes';

/** Each community: about two seconds to fly there, the rest to look at it. */
const TOUR_MS = 4600;

export default function WelcomeScreen() {
  const router = useRouter();
  const calm = useReducedMotion();
  const { ready } = useGlobeStage();
  const frame = useGlobeFrame();
  const { labelTop, contentTop } = welcomeLayout(frame);
  const transition = useGlobeTransition();
  const { state, loginWithGoogle, loginWithApple, clearError } = useAuthFlow();
  const [appleAvailable, setAppleAvailable] = useState(false);
  const [corridor, setCorridor] = useState(0);

  useEffect(() => {
    void isAppleSignInAvailable().then(setAppleAvailable);
  }, []);

  useFocusEffect(
    React.useCallback(() => {
      if (!ready || calm) return;
      const tour = setInterval(() => setCorridor((c) => c + 1), TOUR_MS);
      return () => clearInterval(tour);
    }, [ready, calm]),
  );

  const open = (path: string) => transition.leave(() => router.push(path as never));

  const scene = useMemo<GlobeScene>(() => ({ kind: 'welcome', corridor }), [corridor]);
  const { people, fromFlag, toFlag } = CORRIDORS[corridor % CORRIDORS.length];

  return (
    <GlobeScreen scene={scene} transition={transition}>
      <View
        style={[styles.label, { top: labelTop }]}
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants">
        <Rise key={corridor} delay={350} duration={500} distance={16} style={styles.labelRow}>
          <GlobeText style={styles.labelText}>{fromFlag}</GlobeText>
          <GlobeText style={styles.labelText}>{people}</GlobeText>
          <GlobeText style={styles.labelText}>{toFlag}</GlobeText>
        </Rise>
      </View>

      <GlobeBlock top={contentTop}>
        <Rise delay={150}>
          <GlobeText style={globeTextStyles.title} accessibilityRole="header">
            Find your people,{'\n'}wherever you are.
          </GlobeText>
        </Rise>
        <Rise delay={220}>
          <GlobeText style={styles.line}>
            Join the community from your country, where you live now.
          </GlobeText>
        </Rise>
        <Rise delay={300} style={styles.email}>
          <GlobeButton
            label="Sign up with email"
            onPress={() => open('/(auth)/register')}
            disabled={state.isLoading}
          />
        </Rise>
        <Rise delay={370} style={styles.providers}>
          <SocialAuthButtons
            appleAvailable={appleAvailable}
            onApple={() => void loginWithApple()}
            onGoogle={() => void loginWithGoogle()}
            disabled={state.isLoading}
          />
        </Rise>
        <Rise delay={440} style={styles.login}>
          <AuthFooterLink prompt="Already have an account?" action="Log in" onPress={() => open('/(auth)/login')} />
        </Rise>
        <Rise delay={500} style={styles.legal}>
          <LegalNote />
        </Rise>
      </GlobeBlock>

      {state.error ? (
        <GlobeBlock top={frame.top + 8}>
          <ErrorBanner message={state.error} onDismiss={clearError} />
        </GlobeBlock>
      ) : null}
    </GlobeScreen>
  );
}

const styles = StyleSheet.create({
  label: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  labelRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  labelText: { fontSize: 20, lineHeight: 28, fontWeight: '600', letterSpacing: -0.3 },
  line: { marginTop: 8, fontSize: 15, lineHeight: 22, color: GlobePalette.mutedText },
  email: { marginTop: 18 },
  providers: { marginTop: 10 },
  login: { marginTop: 6 },
  legal: { marginTop: 4 },
});
