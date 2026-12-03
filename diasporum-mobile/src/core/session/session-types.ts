/**
 * Session domain types — the resolved application state for an authenticated user.
 *
 * The backend is the source of truth. These types mirror the API DTOs and are
 * never used to override backend decisions — only to cache them locally for
 * the current session.
 */

import type { ProfileResponse } from "@/features/profile/types/profile-types";
import type { AccountMe } from "@/core/auth/auth-types";
import type {
  MembershipView,
  MyCommunityAccess,
} from "@/features/communities/types/community-types";

/** Ordered onboarding steps. 'main-app' means onboarding is complete. */
export type OnboardingStep =
  | "details"
  | "community-preview"
  | "complete"
  | "main-app";

export const ONBOARDING_STEPS: readonly OnboardingStep[] = [
  "details",
  "community-preview",
  "complete",
  "main-app",
];

/**
 * Resolved session snapshot — everything the app needs to determine the
 * correct destination for an authenticated user.
 */
export interface SessionState {
  /** Account-level identity — always present when authenticated. */
  readonly me: AccountMe;
  /** null when the account has no profile yet (v10.12: profiles are optional). */
  readonly profile: ProfileResponse | null;
  readonly memberships: MembershipView[];
  readonly activeCommunityId: string | null;
  /** Null only while using a legacy backend or when the capability request failed. */
  readonly access: MyCommunityAccess | null;
}

/**
 * Resolves the correct onboarding destination for the current session state.
 * This is the single authoritative routing decision — never duplicate this
 * logic inside individual screens.
 *
 * Flow mirrors the approved design: details (display name, username, origin
 * and current country, saved together) → community preview, where the user
 * joins → completion ("You're in the right place") → main app.
 * The completion screen creates the membership via POST /me/onboarding/complete;
 * the resolver never returns "complete" — it is reached only by navigation.
 */
export function resolveOnboardingStep(state: SessionState): OnboardingStep {
  const p = state.profile;
  const detailsDone =
    p != null &&
    p.originCountryId != null &&
    p.currentCountryId != null &&
    p.displayName != null &&
    p.username != null &&
    p.profileCompleted;
  if (!detailsDone) return "details";
  const hasCommunity =
    state.memberships.length > 0 && state.activeCommunityId != null;
  return hasCommunity ? "main-app" : "community-preview";
}
