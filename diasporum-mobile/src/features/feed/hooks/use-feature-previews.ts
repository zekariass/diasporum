/**
 * useFeedPreviews — lightweight discovery previews injected into the home
 * timeline (the PulseCard pattern, extended to task-oriented features).
 * Each enabled community module contributes at most one card of up to three
 * compact rows that deep-link into the feature; a failed or empty fetch just
 * drops that card rather than blocking the feed.
 */

import { useEffect, useState } from "react";
import type { ComponentProps } from "react";

import type { Ionicons } from "@expo/vector-icons";

import type { ApiClient } from "@/core/api/api-client";
import { useSession } from "@/core/session/session-provider";
import { isCommunityModuleEnabled } from "@/core/session/community-capabilities";
import type { CommunityModuleKey } from "@/features/communities/types/community-types";
import { createEventApi } from "@/features/events/services/event-api";
import { eventDayBadge, formatEventTime } from "@/features/events/utils/event-time";

export interface FeaturePreviewRow {
  id: string;
  title: string;
  /** Compact secondary line (when/where, employer/city…). */
  meta: string;
  /** Deep link into the feature for this row. */
  route: string;
  /** Leading tile — big line + small caption ("23"/"NOV", or an initial). */
  badge?: { text: string; caption?: string };
}

export interface FeaturePreview {
  key: string;
  icon: ComponentProps<typeof Ionicons>["name"];
  title: string;
  subtitle: string;
  rows: FeaturePreviewRow[];
  ctaLabel: string;
  /** Feature index route — the footer's "see all" target. */
  route: string;
  /** Insert the card after this many content rows of the timeline. */
  afterContent: number;
}

const PREVIEW_SIZE = 3;

async function loadEvents(client: ApiClient): Promise<FeaturePreview | null> {
  const page = await createEventApi(client).discover({}, undefined, PREVIEW_SIZE);
  const rows: FeaturePreviewRow[] = page.items.slice(0, PREVIEW_SIZE).map((item) => {
    const e = item.event;
    const tz = e.timezone || "UTC";
    // The badge carries the date — the meta line keeps weekday + time + place.
    const dayBadge = eventDayBadge(e.startsAt, tz);
    const meta = [
      formatEventTime(e.startsAt, tz),
      e.locationName ?? (e.eventMode === "ONLINE_EXTERNAL" ? "Online" : null),
    ]
      .filter(Boolean)
      .join(" · ");
    return {
      id: e.id,
      title: e.title,
      meta,
      route: `/(app)/events/${e.id}`,
      badge: { text: dayBadge.day, caption: dayBadge.month },
    };
  });
  if (!rows.length) return null;
  return {
    key: "events",
    icon: "calendar-outline",
    title: "Upcoming events",
    subtitle: "From your community and beyond",
    rows,
    ctaLabel: "See all events",
    route: "/(app)/events",
    afterContent: 6,
  };
}

const PREVIEWS: {
  module: CommunityModuleKey;
  load: (client: ApiClient) => Promise<FeaturePreview | null>;
}[] = [
  { module: "EVENTS", load: loadEvents },
];

export function useFeedPreviews({
  enabled = true,
  reloadKey = 0,
}: { enabled?: boolean; reloadKey?: number } = {}) {
  const { apiClient, session } = useSession();
  const [previews, setPreviews] = useState<FeaturePreview[]>([]);

  useEffect(() => {
    if (!enabled) return;
    const loads = PREVIEWS.filter((def) =>
      isCommunityModuleEnabled(session?.access, def.module),
    ).map((def) => def.load(apiClient).catch(() => null));
    let cancelled = false;
    void Promise.all(loads).then((results) => {
      if (!cancelled) {
        setPreviews(results.filter((p): p is FeaturePreview => p != null));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [enabled, apiClient, session?.access, reloadKey]);

  return enabled ? previews : [];
}
