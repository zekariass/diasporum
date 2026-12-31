import React, { useEffect } from 'react';
import { router } from 'expo-router';
import { DatingHeader } from '../components/dating-header';
import { DatingError, DatingLoading, DatingScreen } from '../components/dating-kit';
import { useMatchmakingEligibility } from '../hooks/use-matchmaking-eligibility';
import DatingDobScreen from './dob-screen';
import DatingIntroScreen from './dating-intro-screen';
import DatingStatusScreen from './dating-status-screen';
import DiscoveryScreen from './discovery-screen';

/**
 * Dating entry router — the backend `/eligibility` read decides which experience
 * applies: intro (no profile), setup redirect (incomplete), a restricted-status
 * screen, or discovery (eligible). Discovery itself is enforced server-side, so
 * navigation and deep links cannot bypass these checks.
 */
export default function MatchmakingEntryScreen() {
  const { eligibility, loading, error, refresh } = useMatchmakingEligibility();

  useEffect(() => {
    if (eligibility?.reason === 'PROFILE_INCOMPLETE') {
      router.replace('/(app)/matchmaking/setup' as never);
    }
  }, [eligibility?.reason]);

  // Re-checks on focus run behind the list: replacing it would lose the
  // member's place, and the backend enforces eligibility on every request.
  if (eligibility?.eligible) return <DiscoveryScreen />;
  if (loading || (!eligibility && !error)) return <DatingLoading message="Opening Dating" />;
  if (error || !eligibility) {
    return (
      <DatingScreen>
        <DatingHeader title="Dating" />
        <DatingError message={error ?? 'Dating status could not be loaded.'}
          onRetry={() => void refresh()} />
      </DatingScreen>
    );
  }
  // No stored DOB → collect it before anything else; saving refreshes
  // eligibility and the backend resolves the next step (18+ vs under-18).
  if (eligibility.reason === 'DOB_REQUIRED') {
    return <DatingDobScreen onSaved={() => void refresh()} />;
  }
  if (eligibility.reason === 'NO_PROFILE') return <DatingIntroScreen />;
  // PROFILE_INCOMPLETE redirects to setup in the effect above.
  if (eligibility.reason === 'PROFILE_INCOMPLETE') return <DatingLoading />;
  return <DatingStatusScreen eligibility={eligibility} onChanged={() => void refresh()} />;
}
