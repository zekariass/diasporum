/**
 * The communities the signed-in user has joined — derived from the session
 * (ACTIVE memberships ∩ server-resolved access contexts). Zero extra network
 * calls: `my-access` already carries name, countries and effective access
 * type for every usable membership.
 */

import { useMemo } from "react";

import { useSession } from "@/core/session/session-provider";
import type { CommunityRef } from "../types/community-targeting.types";
import { joinedCommunityRefs } from "../utils/community-targeting.utils";

export interface JoinedCommunities {
  /** Joined communities as display refs, session-order. */
  readonly communities: CommunityRef[];
  /** The user's persisted active community (session.activeCommunityId). */
  readonly activeCommunityId: string | null;
  /** The user's Default (primary) community from my-access. */
  readonly defaultCommunityId: string | null;
  /** True while the session itself is still loading. */
  readonly loading: boolean;
}

export function useJoinedCommunities(): JoinedCommunities {
  const { session, isLoading } = useSession();
  const communities = useMemo(() => joinedCommunityRefs(session), [session]);
  return {
    communities,
    activeCommunityId: session?.activeCommunityId ?? null,
    defaultCommunityId: session?.access?.defaultCommunityId ?? null,
    loading: session == null && isLoading,
  };
}
