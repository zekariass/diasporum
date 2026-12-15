import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";

import { useJoinedCommunities } from "@/features/communities/hooks/use-joined-communities";
import {
  ALL_COMMUNITIES,
  getChosenCommunities,
  loadChosenCommunity,
  setChosenCommunity,
  subscribeChosenCommunity,
} from "../services/community-preference";
import { buildCommunityChoices, pickCommunity } from "../utils/browse-community";
import { useCountryCommunities } from "./use-country-communities";

/**
 * The community the Shop home is filtered by, for the country being shopped in — it follows the
 * country picker. Offers the communities living in that country (the buyer's own first); defaults to
 * their home community there (else the one they are browsing, another they joined, else "All
 * communities"). A choice made with `selectCommunity` is remembered on the device for that country.
 * `selectedId` null means "All communities".
 */
export function useShopCommunity(countryId: string | null) {
  const { communities: joined, defaultCommunityId, activeCommunityId } = useJoinedCommunities();
  const { communities: catalogue, loading } = useCountryCommunities(countryId);
  const saved = useSyncExternalStore(subscribeChosenCommunity, getChosenCommunities, getChosenCommunities);
  useEffect(() => {
    if (countryId) loadChosenCommunity(countryId);
  }, [countryId]);
  const savedHere = countryId ? saved[countryId] ?? null : null;
  const choices = useMemo(
    () => buildCommunityChoices({ countryId, joined, catalogue, homeId: defaultCommunityId }),
    [countryId, joined, catalogue, defaultCommunityId],
  );
  const selectedId = useMemo(
    () => pickCommunity(choices, savedHere, ALL_COMMUNITIES, defaultCommunityId, activeCommunityId),
    [choices, savedHere, defaultCommunityId, activeCommunityId],
  );
  const selected = useMemo(() => choices.find((c) => c.id === selectedId) ?? null, [choices, selectedId]);
  const selectCommunity = useCallback(
    (id: string | null) => {
      if (countryId) setChosenCommunity(countryId, id ?? ALL_COMMUNITIES);
    },
    [countryId],
  );
  return { choices, selectedId, selected, selectCommunity, loading };
}
