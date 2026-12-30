/**
 * Onboarding route group layout.
 * Guards: must be authenticated AND not yet fully onboarded.
 * If onboarding is complete, redirects to the main app tabs.
 * If unauthenticated, redirects to login.
 */

import { Redirect, Stack } from 'expo-router';

import { useAuth } from '@/core/auth/auth-provider';
import { t } from '@/core/i18n';
import { useSession } from '@/core/session/session-provider';
import { GlobeStatus } from '@/features/globe/components/globe-screen';
import { ErrorState } from '@/shared/components/error-state';

export default function OnboardingLayout() {
  const { authState } = useAuth();
  const { session, isLoading, error, onboardingStep, refresh } = useSession();

  if (authState.status === 'loading' || isLoading) {
    return <GlobeStatus message={t('onboarding.settingUp')} keepScene />;
  }

  if (authState.status === 'unauthenticated') {
    return <Redirect href="/(auth)/login" />;
  }

  if (error && !session) {
    return <ErrorState message={error} onRetry={refresh} />;
  }

  if (onboardingStep === 'main-app') {
    return <Redirect href="/(app)/(tabs)" />;
  }

  return (
    <Stack
      screenOptions={{
        headerShown: false,
        // The screens bring themselves in and out over the globe.
        animation: 'none',
        gestureEnabled: false,
      }}
    />
  );
}
