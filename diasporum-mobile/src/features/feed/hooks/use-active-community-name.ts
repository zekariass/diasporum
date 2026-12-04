/**
 * Name of the community being browsed, for the Home header. The access snapshot
 * carries it; older backends fall back to the community detail endpoint.
 */
import { useEffect, useMemo, useState } from "react";
import { activeCommunityContext } from "@/core/session/community-capabilities";
import { useSession } from "@/core/session/session-provider";
import { createFeedApi } from "../services/feed-api";

export function useActiveCommunityName(): string | null {
  const { session, apiClient } = useSession();
  const api = useMemo(() => createFeedApi(apiClient), [apiClient]);
  const activeId = session?.activeCommunityId ?? null;
  const fromAccess = activeCommunityContext(session?.access)?.communityName ?? null;
  const [fetched, setFetched] = useState<{ id: string; name: string } | null>(null);

  useEffect(() => {
    if (fromAccess || !activeId) return;
    let cancelled = false;
    Promise.resolve(api.communityDetail?.(activeId))
      .then((c) => {
        if (!cancelled && c?.name) setFetched({ id: activeId, name: c.name });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [api, activeId, fromAccess]);

  return fromAccess ?? (fetched?.id === activeId ? fetched.name : null);
}
