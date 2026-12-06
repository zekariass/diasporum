import { useEffect, useState } from "react";

import type { ApiClient } from "@/core/api/api-client";
import { useSession } from "@/core/session/session-provider";
import { createTaxonomyApi } from "@/features/onboarding/services/taxonomy-api";
import { communityCode } from "../utils/community-code";

/** A community's countries never change, so its letters are worked out once. */
const codes = new Map<string, string>();
const countryLists = new WeakMap<ApiClient, Promise<Map<string, string>>>();

function isoByCountryId(client: ApiClient): Promise<Map<string, string>> {
  let list = countryLists.get(client);
  if (!list) {
    list = (async () => {
      const res = await createTaxonomyApi(client).countries({ active: true });
      return new Map(res.items.map((c) => [c.id, c.iso2]));
    })();
    list.catch(() => countryLists.delete(client));
    countryLists.set(client, list);
  }
  return list;
}

/** Icon letters such as "ETUK", or null until (or unless) they can be resolved. */
export function useCommunityCode(communityId: string | null | undefined): string | null {
  const { apiClient, session } = useSession();
  const joined = session?.access?.communities.find((c) => c.communityId === communityId);
  const originId = joined?.originCountryId;
  const destinationId = joined?.destinationCountryId;
  const [resolved, setResolved] = useState<{ id: string; code: string } | null>(null);

  useEffect(() => {
    if (!communityId || codes.has(communityId)) return;
    let cancelled = false;
    (async () => {
      try {
        const community =
          originId && destinationId
            ? { originCountryId: originId, destinationCountryId: destinationId }
            : await createTaxonomyApi(apiClient).community(communityId);
        const iso = await isoByCountryId(apiClient);
        const code = communityCode(
          iso.get(community.originCountryId),
          iso.get(community.destinationCountryId ?? ""),
        );
        if (!code) return;
        codes.set(communityId, code);
        if (!cancelled) setResolved({ id: communityId, code });
      } catch {
        // The icon keeps the name's initials.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [apiClient, communityId, originId, destinationId]);

  if (!communityId) return null;
  return codes.get(communityId) ?? (resolved?.id === communityId ? resolved.code : null);
}
