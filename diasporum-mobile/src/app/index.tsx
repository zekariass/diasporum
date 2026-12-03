/**
 * Root index — resolves the correct initial destination based on
 * auth state and backend onboarding state.
 *
 * While the app boots, the branded splash overlay (AnimatedSplashOverlay)
 * is on top. When it fades, this screen is revealed underneath: the
 * bootstrap screen with real init progress — or nothing, if boot was fast
 * enough to have already redirected.
 */

import { Redirect } from 'expo-router';

import { useAuth } from '@/core/auth/auth-provider';
import type { AuthState } from '@/core/auth/auth-types';
import { useSession } from '@/core/session/session-provider';
import {
  BootstrapScreen,
  type BootstrapStep,
} from '@/shared/components/bootstrap-screen';
import { ErrorState } from '@/shared/components/error-state';
import { STEP_ROUTES } from '@/features/onboarding/hooks/use-onboarding';

/**
 * Maps the real boot pipeline onto the three bootstrap rows:
 *   1. Checking your session   — SecureStore read + token refresh (auth restore)
 *   2. Loading your profile    — the parallel session fetch (me/profile/communities)
 *   3. Preparing your experience — final route resolution
 * No step reports success for work that hasn't run.
 */
function bootstrapSteps(
  authState: AuthState,
  sessionLoading: boolean,
  sessionError: boolean,
): BootstrapStep[] {
  const step1 =
    authState.status === 'loading'
      ? 'active'
      : 'completed';
  const step2 =
    authState.status === 'loading'
      ? 'pending'
      : sessionError
        ? 'error'
        : sessionLoading
          ? 'active'
          : 'completed';
  const step3 =
    authState.status === 'authenticated' && !sessionLoading && !sessionError
      ? 'active'
      : 'pending';

  return [
    { id: 'session', label: 'Checking your session',      icon: 'shield-checkmark-outline', status: step1 },
    { id: 'profile', label: 'Loading your profile',       icon: 'cloud-download-outline',   status: step2 },
    { id: 'ready',   label: 'Preparing your experience',  icon: 'sparkles-outline',         status: step3 },
  ];
}

export default function Index() {
  const { authState } = useAuth();
  const { session, isLoading, error, onboardingStep, refresh } = useSession();

  const steps = bootstrapSteps(authState, isLoading, Boolean(error));

  if (authState.status === 'loading' || (authState.status === 'authenticated' && isLoading)) {
    return <BootstrapScreen steps={steps} />;
  }

  if (authState.status === 'unauthenticated') {
    return <Redirect href={"/(auth)/welcome" as never} />;
  }

  if (error && !session) {
    return <ErrorState message={error} onRetry={refresh} />;
  }

  if (!session) {
    return <BootstrapScreen steps={steps} />;
  }

  return <Redirect href={STEP_ROUTES[onboardingStep] as never} />;
}
