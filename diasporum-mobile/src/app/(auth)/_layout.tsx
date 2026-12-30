/**
 * Unauthenticated route group layout.
 * Authenticated users are redirected away from this group.
 */

import { Redirect, Stack } from 'expo-router';

import { useAuth } from '@/core/auth/auth-provider';
import { t } from '@/core/i18n';
import { GlobeStatus } from '@/features/globe/components/globe-screen';

export default function AuthLayout() {
  const { authState } = useAuth();

  if (authState.status === 'loading') {
    return <GlobeStatus message={t('auth.checkingSession')} />;
  }

  if (authState.status === 'authenticated') {
    // The root screen loads the session, then picks onboarding or the app.
    return <Redirect href="/" />;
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
