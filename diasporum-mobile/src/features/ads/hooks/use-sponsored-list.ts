/**
 * useSponsoredList — drops sponsored slots for one placement into a FlatList.
 *
 * Wraps useSponsoredSlots (loading, community scoping, click/impression
 * reporting) and interleaveSponsored (positions), and supplies the FlatList
 * viewability props that report an impression once an ad row is half visible.
 * With no eligible ads the rows are exactly the content items, so the host
 * screen is unchanged.
 */

import { useCallback, useMemo, useState } from "react";

import { useSession } from "@/core/session/session-provider";
import type { AdPlacementCode } from "../types/ads-types";
import {
  interleaveSponsored,
  LIST_EVERY,
  LIST_FIRST_AFTER,
  type InterleaveOptions,
  type SponsoredRow,
} from "../utils/sponsored-rows";
import { useSponsoredSlots } from "./use-sponsored-slots";

interface Options extends InterleaveOptions {
  limit?: number;
  reloadKey?: unknown;
  enabled?: boolean;
  /** Community the list is narrowed to; the active community when none is. */
  communityId?: string | null;
}

export function useSponsoredList<T>(
  placement: AdPlacementCode,
  items: readonly T[],
  /** Must be stable (module-level), since it feeds the row memo. */
  keyOf: (item: T) => string,
  {
    limit = 2,
    reloadKey,
    enabled = true,
    communityId,
    firstAfter = LIST_FIRST_AFTER,
    every = LIST_EVERY,
  }: Options = {},
) {
  const { session } = useSession();
  const { slots, reportImpression, open } = useSponsoredSlots(
    placement,
    communityId ?? session?.activeCommunityId,
    { limit, reloadKey, enabled },
  );

  const rows = useMemo<SponsoredRow<T>[]>(
    () => interleaveSponsored(items, slots, keyOf, { firstAfter, every }),
    [items, slots, keyOf, firstAfter, every],
  );

  // FlatList forbids swapping this callback after mount; reportImpression is
  // stable for the lifetime of the api client.
  const onViewableItemsChanged = useCallback(
    ({ viewableItems }: { viewableItems: { item: unknown }[] }) => {
      for (const token of viewableItems) {
        const row = token.item as SponsoredRow<T> | null;
        if (row && row.kind === "ad") reportImpression(row.slot);
      }
    },
    [reportImpression],
  );
  const [viewabilityConfig] = useState({ itemVisiblePercentThreshold: 50 });

  return { rows, slots, open, reportImpression, onViewableItemsChanged, viewabilityConfig };
}

export const sponsoredRowKey = <T>(row: SponsoredRow<T>) => row.key;
