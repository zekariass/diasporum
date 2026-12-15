import { useCallback, useMemo, useSyncExternalStore } from "react";

import { useJoinedCommunities } from "@/features/communities/hooks/use-joined-communities";
import {
  ALL_COMMUNITIES,
  getChosenCommunity,
  setChosenCommunity,
  subscribeChosenCommunity,
} from "../services/community-preference";
import { buildCommunityChoices, pickCommunity } from "../utils/browse-community";

/**
 * The community the Shop home is filtered by. Defaults to the buyer's home community (else the one
 * they are browsing, else "All communities"); a choice made with `selectCommunity` is remembered on
 * the device. `selectedId` null means "All communities".
 */
export function useShopCommunity() {
  const { communities, defaultCommunityId, activeCommunityId } = useJoinedCommunities();
  const saved = useSyncExternalStore(subscribeChosenCommunity, getChosenCommunity, getChosenCommunity);
  const choices = useMemo(
    () => buildCommunityChoices(communities, defaultCommunityId, activeCommunityId),
    [communities, defaultCommunityId, activeCommunityId],
  );
  const selectedId = useMemo(
    () => pickCommunity(choices, saved, ALL_COMMUNITIES, defaultCommunityId, activeCommunityId),
    [choices, saved, defaultCommunityId, activeCommunityId],
  );
  const selected = useMemo(() => choices.find((c) => c.id === selectedId) ?? null, [choices, selectedId]);
  const selectCommunity = useCallback(
    (id: string | null) => setChosenCommunity(id ?? ALL_COMMUNITIES),
    [],
  );
  return { choices, selectedId, selected, selectCommunity };
}
