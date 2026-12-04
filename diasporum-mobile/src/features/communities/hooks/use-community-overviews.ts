/**
 * Overviews for the given communities. An older backend (or a failed call)
 * leaves the map empty and callers show names without counts.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { useSession } from "@/core/session/session-provider";
import { createCommunityApi } from "../services/community-api";
import type { CommunityOverview } from "../types/community-types";

const BATCH = 50;

export function useCommunityOverviews(ids: string[], enabled = true) {
  const { apiClient } = useSession();
  const api = useMemo(() => createCommunityApi(apiClient), [apiClient]);
  const key = [...new Set(ids)].sort().join(",");
  const [byId, setById] = useState<Map<string, CommunityOverview>>(() => new Map());
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!enabled || key === "") return;
    let cancelled = false;
    const all = key.split(",");
    const batches: string[][] = [];
    for (let i = 0; i < all.length; i += BATCH) batches.push(all.slice(i, i + BATCH));
    Promise.all(batches.map((b) => Promise.resolve(api.overview?.(b)).then((r) => r?.items ?? [])))
      .then((pages) => {
        if (cancelled) return;
        setById((prev) => {
          const next = new Map(prev);
          for (const o of pages.flat()) next.set(o.communityId, o);
          return next;
        });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [api, key, enabled, version]);

  const reload = useCallback(() => setVersion((v) => v + 1), []);
  return { byId, reload };
}
