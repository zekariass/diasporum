import { useEffect, useMemo, useState } from "react";

import { useSession } from "@/core/session/session-provider";
import type { CommunityRef } from "@/features/communities/types/community-targeting.types";
import { communityRefFromView } from "@/features/communities/utils/community-targeting.utils";
import { createTaxonomyApi } from "@/features/onboarding/services/taxonomy-api";

/** Communities per country, kept for the life of the app: the list barely changes and the picker reopens often. */
const cache = new Map<string, CommunityRef[]>();

/**
 * The active communities that live in `countryId`, for the Shop's community picker. The picker works
 * without them (the buyer's own communities are already in the session), so a failed or slow request
 * only means a shorter list.
 */
export function useCountryCommunities(countryId: string | null) {
  const { apiClient } = useSession();
  const api = useMemo(() => createTaxonomyApi(apiClient), [apiClient]);
  const [loaded, setLoaded] = useState<{ countryId: string; items: CommunityRef[] } | null>(null);

  useEffect(() => {
    if (!countryId) return;
    let live = true;
    const cached = cache.get(countryId);
    const request = cached
      ? Promise.resolve(cached)
      : api.communities({ destinationCountryId: countryId, active: true, size: 100 })
        .then((page) => page.items.map(communityRefFromView))
        .then((items) => { cache.set(countryId, items); return items; });
    request
      .then((items) => { if (live) setLoaded({ countryId, items }); })
      .catch(() => { if (live) setLoaded({ countryId, items: [] }); });
    return () => { live = false; };
  }, [api, countryId]);

  const ready = countryId !== null && loaded?.countryId === countryId;
  return {
    communities: ready ? loaded.items : [],
    loading: countryId !== null && !ready,
  };
}

/** Test seam. */
export function resetCountryCommunitiesForTests() {
  cache.clear();
}
