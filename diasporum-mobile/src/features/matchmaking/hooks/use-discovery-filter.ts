/**
 * The country and community pickers above discovery: what can be chosen, what
 * is chosen, and turning dating on in a joined community from the picker.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useSession } from "@/core/session/session-provider";
import type { MatchmakingApi } from "../services/matchmaking-api";
import {
  loadDiscoveryFilter,
  saveDiscoveryFilter,
} from "../services/discovery-filter-preference";
import type {
  DiscoveryFilter,
  DiscoveryOptions,
} from "../types/matchmaking-types";
import {
  effectiveSelection,
  joinedCommunities,
  preferencesRequest,
} from "../utils/dating-communities";

const NOTHING: DiscoveryFilter = { countryId: null, communityId: null };

/** Drops choices that are gone, e.g. a community the member has since left. */
function valid(filter: DiscoveryFilter, options: DiscoveryOptions): DiscoveryFilter {
  return {
    countryId: options.countries.some((c) => c.id === filter.countryId)
      ? filter.countryId
      : null,
    communityId: options.communities.some(
      (c) => c.id === filter.communityId && c.state === "DATING",
    )
      ? filter.communityId
      : null,
  };
}

export function useDiscoveryFilter(api: MatchmakingApi) {
  const { session } = useSession();
  const userId = session?.me?.id ?? null;
  const [options, setOptions] = useState<DiscoveryOptions | null>(null);
  const [stored, setStored] = useState<DiscoveryFilter>(NOTHING);
  // Discovery waits for this, so a remembered choice loads once, not twice.
  const [ready, setReady] = useState(false);
  const live = useRef(true);

  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  /** Best effort: without options the pickers hide and everyone is shown. */
  const reload = useCallback(async () => {
    const next = await api.discoveryOptions().catch(() => null);
    if (live.current && next?.countries && next.communities) setOptions(next);
  }, [api]);

  useEffect(() => {
    let current = true;
    void Promise.all([loadDiscoveryFilter(userId), reload()]).then(([saved]) => {
      if (!current) return;
      setStored(saved);
      setReady(true);
    });
    return () => {
      current = false;
    };
  }, [reload, userId]);

  const filter = useMemo(
    () => (options ? valid(stored, options) : NOTHING),
    [options, stored],
  );

  const choose = useCallback(
    (next: DiscoveryFilter) => {
      setStored(next);
      void saveDiscoveryFilter(userId, next);
    },
    [userId],
  );

  const selectCountry = useCallback(
    (countryId: string | null) => {
      const community = options?.communities.find(
        (c) => c.id === filter.communityId,
      );
      choose({
        countryId,
        // The community list follows the country, so a community from
        // somewhere else would be an invisible second filter.
        communityId:
          !countryId || community?.countryId === countryId
            ? filter.communityId
            : null,
      });
    },
    [choose, filter.communityId, options],
  );

  const selectCommunity = useCallback(
    (communityId: string | null) =>
      choose({ countryId: filter.countryId, communityId }),
    [choose, filter.countryId],
  );

  const showEveryone = useCallback(() => choose(NOTHING), [choose]);

  /** Adds a joined community to the member's dating communities and opens it. */
  const startDatingIn = useCallback(
    async (communityId: string) => {
      const preferences = await api.preferences();
      const joined = joinedCommunities(session);
      const selected = effectiveSelection(
        preferences.communityIds,
        joined,
        session?.activeCommunityId,
      );
      await api.savePreferences({
        ...preferencesRequest(preferences, joined),
        communityIds: [...new Set([...selected, communityId])],
      });
      await reload();
      choose({ countryId: filter.countryId, communityId });
    },
    [api, choose, filter.countryId, reload, session],
  );

  return {
    options,
    ready,
    countryId: filter.countryId ?? null,
    communityId: filter.communityId ?? null,
    selectCountry,
    selectCommunity,
    showEveryone,
    startDatingIn,
    reload,
  };
}

export type DiscoveryFilterState = ReturnType<typeof useDiscoveryFilter>;
