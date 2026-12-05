/** The small server facts the profile header and community rows need. */
import { useEffect, useMemo, useState } from "react";

import { useSession } from "@/core/session/session-provider";
import { createCommunityApi } from "@/features/communities/services/community-api";
import { createFeedApi } from "@/features/feed/services/feed-api";

/** Name of the member's country of origin, once known. */
export function useCountryName(countryId: string | null | undefined): string | null {
  const { apiClient } = useSession();
  const api = useMemo(() => createFeedApi(apiClient), [apiClient]);
  const [found, setFound] = useState<{ id: string; name: string } | null>(null);
  useEffect(() => {
    if (!countryId) return;
    let live = true;
    api
      .countryDetail(countryId)
      .then((c) => live && setFound({ id: countryId, name: c.name }))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [api, countryId]);
  return found && found.id === countryId ? found.name : null;
}

/** Member totals for the given communities; unknown ones are simply absent. */
export function useMemberCounts(communityIds: string[]): Record<string, number> {
  const { apiClient } = useSession();
  const api = useMemo(() => createCommunityApi(apiClient), [apiClient]);
  const key = communityIds.slice(0, 50).join(",");
  const [counts, setCounts] = useState<Record<string, number>>({});
  useEffect(() => {
    if (!key) return;
    let live = true;
    api
      .overview(key.split(","))
      .then((r) => {
        if (live) setCounts(Object.fromEntries(r.items.map((o) => [o.communityId, o.memberCount])));
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [api, key]);
  return counts;
}
