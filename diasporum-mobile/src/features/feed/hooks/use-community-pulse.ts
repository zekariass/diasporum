/**
 * Loads the community pulse for the feed card. `refresh()` re-fetches with
 * the currently displayed suggestion ids as `exclude`, so the server draws a
 * different set of members when the pool allows it.
 *
 * `follow(userId)` handles the suggested-members Follow button with an
 * optimistic flip to "Following"; failures roll back silently (the button
 * stays a Follow affordance and can be tapped again).
 */

import { useCallback, useEffect, useRef, useState } from "react";

import { createCommunityApi } from "@/features/communities/services/community-api";
import type { CommunityPulse } from "@/features/communities/types/community-types";
import { createExploreApi } from "@/features/feed/services/explore-api";
import { useSession } from "@/core/session/session-provider";

export function useCommunityPulse(
  communityId: string | null | undefined,
  { reloadKey = 0, enabled = true }: { reloadKey?: number; enabled?: boolean } = {},
) {
  const { apiClient } = useSession();
  const [pulse, setPulse] = useState<CommunityPulse | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [followedIds, setFollowedIds] = useState<Set<string>>(new Set());
  const [followBusyId, setFollowBusyId] = useState<string | null>(null);
  const shownIds = useRef<string[]>([]);

  const load = useCallback(
    async (exclude: string[]) => {
      const p = await createCommunityApi(apiClient).pulse(communityId!, exclude);
      setPulse(p);
      shownIds.current = p.suggestedMembers.map((m) => m.profile.id);
    },
    [apiClient, communityId],
  );

  useEffect(() => {
    if (!enabled || !communityId) return;
    let cancelled = false;
    createCommunityApi(apiClient)
      .pulse(communityId)
      .then((p) => {
        if (cancelled) return;
        setPulse(p);
        shownIds.current = p.suggestedMembers.map((m) => m.profile.id);
      })
      .catch(() => {
        if (!cancelled) setPulse(null);
      });
    return () => {
      cancelled = true;
    };
  }, [enabled, apiClient, communityId, reloadKey]);

  /** Card refresh button — new random draw excluding what's on screen. */
  const refresh = useCallback(async () => {
    if (!enabled || !communityId || refreshing) return;
    setRefreshing(true);
    try {
      await load(shownIds.current);
    } catch {
      // keep the current card on a failed refresh — the list stays usable
    } finally {
      setRefreshing(false);
    }
  }, [enabled, communityId, refreshing, load]);

  const follow = useCallback(
    async (userId: string) => {
      if (followBusyId) return;
      setFollowBusyId(userId);
      const wasFollowed = followedIds.has(userId);
      setFollowedIds((prev) => new Set(prev).add(userId));
      try {
        const api = createExploreApi(apiClient);
        if (wasFollowed) {
          await api.unfollow(userId);
          setFollowedIds((prev) => {
            const next = new Set(prev);
            next.delete(userId);
            return next;
          });
        } else {
          await api.follow(userId);
        }
      } catch {
        if (!wasFollowed) {
          setFollowedIds((prev) => {
            const next = new Set(prev);
            next.delete(userId);
            return next;
          });
        }
      } finally {
        setFollowBusyId(null);
      }
    },
    [apiClient, followedIds, followBusyId],
  );

  return { pulse, refreshing, refresh, followedIds, followBusyId, follow };
}
