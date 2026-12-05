/**
 * Dating communities: only communities the member has joined, and that share
 * their origin or residence country, can be chosen. The choice decides both
 * whose profiles appear and where their own appears.
 * With nothing chosen the backend uses the active community.
 */
import type { SessionState } from "@/core/session/session-types";
import type {
  MatchmakingPreferences,
  MatchmakingPreferencesRequest,
} from "../types/matchmaking-types";

export interface DatingCommunity {
  id: string;
  name: string;
  isDefault: boolean;
}

type SessionLike = Partial<
  Pick<SessionState, "access" | "memberships" | "activeCommunityId">
> | null | undefined;

export function joinedCommunities(session: SessionLike): DatingCommunity[] {
  const member = new Set(
    (session?.memberships ?? [])
      .filter((m) => m.status === "ACTIVE")
      .map((m) => m.communityId),
  );
  const defaultId = session?.access?.defaultCommunityId;
  return (session?.access?.communities ?? [])
    .filter((c) => member.has(c.communityId) && c.sharesCountry !== false)
    .map((c) => ({ id: c.communityId, name: c.communityName, isDefault: c.communityId === defaultId }))
    .sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || a.name.localeCompare(b.name));
}

/** What the backend will actually use for this stored selection. */
export function effectiveSelection(
  stored: string[] | undefined,
  joined: DatingCommunity[],
  activeId: string | null | undefined,
): string[] {
  const live = (stored ?? []).filter((id) => joined.some((c) => c.id === id));
  if (live.length > 0) return live;
  return activeId && joined.some((c) => c.id === activeId) ? [activeId] : [];
}

/**
 * A save request from stored preferences. Communities the member has left are
 * dropped (the backend rejects them), and "verified only" is always off until
 * profile verification exists, since it would hide everyone.
 */
export function preferencesRequest(
  preferences: MatchmakingPreferences,
  joined: DatingCommunity[],
  changes: Partial<MatchmakingPreferencesRequest> = {},
): MatchmakingPreferencesRequest {
  const next: MatchmakingPreferencesRequest = {
    minAge: preferences.minAge,
    maxAge: preferences.maxAge,
    maxDistanceKm: preferences.maxDistanceKm,
    hasChildrenPreference: preferences.hasChildrenPreference,
    wantsChildrenPreference: preferences.wantsChildrenPreference,
    religionIds: preferences.religionIds ?? [],
    languageIds: preferences.languageIds ?? [],
    communityIds: preferences.communityIds ?? [],
    ...changes,
    showVerifiedOnly: false,
  };
  if (joined.length > 0) {
    next.communityIds = next.communityIds.filter((id) => joined.some((c) => c.id === id));
  }
  return next;
}
