/**
 * useHappeningNow — the next few events for the Home "Happening now" strip:
 * the browsed community's upcoming events (every community's in the merged
 * view), soonest first, from the events discovery API. Expired and cancelled
 * events are dropped; a failed fetch just hides the strip.
 */
import { useEffect, useState } from "react";

import { isCommunityModuleEnabled } from "@/core/session/community-capabilities";
import { useSession } from "@/core/session/session-provider";
import { createEventApi } from "@/features/events/services/event-api";
import type { EventItem } from "@/features/events/types/event-types";
import { eventExpired } from "@/features/events/utils/event-time";

/** Cards fetched for the strip. */
export const HAPPENING_NOW_SIZE = 6;

export function useHappeningNow({
  viewingAll,
  reloadKey = 0,
}: {
  viewingAll: boolean;
  /** Bump to refetch (pull to refresh). */
  reloadKey?: number;
}): EventItem[] {
  const { apiClient, session } = useSession();
  const communityId = session?.activeCommunityId ?? null;
  const enabled = isCommunityModuleEnabled(session?.access, "EVENTS");
  /** What the strip lists; results for another scope are never shown. */
  const scope = viewingAll ? "*" : communityId;
  const [loaded, setLoaded] = useState<{ scope: string; items: EventItem[] } | null>(null);

  useEffect(() => {
    if (!enabled || !scope) return;
    let cancelled = false;
    createEventApi(apiClient)
      .discover(scope === "*" ? {} : { communityId: scope }, undefined, HAPPENING_NOW_SIZE)
      .then((page) => {
        if (cancelled) return;
        const items = (page?.items ?? []).filter(
          (item) => !item.event.cancelledAt && !eventExpired(item.event),
        );
        setLoaded({ scope, items });
      })
      .catch(() => {
        if (!cancelled) setLoaded({ scope, items: [] });
      });
    return () => {
      cancelled = true;
    };
  }, [apiClient, enabled, scope, reloadKey]);

  return enabled && loaded != null && loaded.scope === scope ? loaded.items : [];
}
