/**
 * Root index — resolves the correct initial destination based on
 * auth state and backend onboarding state.
 *
 * At launch the splash (GlobeStage) is on top until this has an answer. After
 * logging in it shows the same turning globe while the session loads.
 */

import { Redirect } from 'expo-router';

import { useAuth } from '@/core/auth/auth-provider';
import { useSession } from '@/core/session/session-provider';
import { GlobeStatus } from '@/features/globe/components/globe-screen';
import { ErrorState } from '@/shared/components/error-state';
import { STEP_ROUTES } from '@/features/onboarding/hooks/use-onboarding';

export default function Index() {
  const { authState } = useAuth();
  const { session, isLoading, error, onboardingStep, refresh } = useSession();

  if (authState.status === 'unauthenticated') {
    return <Redirect href={"/(auth)/welcome" as never} />;
  }

  if (authState.status === 'authenticated' && !isLoading) {
    if (session) return <Redirect href={STEP_ROUTES[onboardingStep] as never} />;
    if (error) return <ErrorState message={error} onRetry={refresh} />;
  }

  return (
    <GlobeStatus
      message={authState.status === 'loading' ? 'Checking your session…' : 'Loading your profile…'}
    />
  );
}
