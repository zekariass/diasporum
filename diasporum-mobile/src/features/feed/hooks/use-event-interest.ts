/**
 * useEventInterest — the "Interested" button on Home's event rows: updates the
 * row at once, then settles on the server's counts (or puts the row back).
 */
import { useCallback, useMemo, useRef } from "react";

import { ApiError } from "@/core/api/api-error";
import { t } from "@/core/i18n";
import { useSession } from "@/core/session/session-provider";
import { createEventApi } from "@/features/events/services/event-api";
import type { ParticipantCounts, RsvpStatus } from "@/features/events/types/event-types";
import { appAlert } from "@/shared/components/alert-host";
import type { FeedItem, FeedPayload } from "../types/feed-types";

function withRsvp(
  payload: FeedPayload,
  myRsvp: RsvpStatus | null,
  counts: Pick<ParticipantCounts, "interested"> & Partial<ParticipantCounts>,
): FeedPayload {
  const { event } = payload;
  if (!event) return payload;
  return {
    ...payload,
    myRsvp,
    event: {
      ...event,
      interestedCount: counts.interested,
      rsvpCount: counts.going ?? event.rsvpCount,
      attendingCount: counts.attending ?? event.attendingCount,
    },
  };
}

export function useEventInterest(
  updatePost: (id: string, updates: Partial<FeedItem>) => void,
) {
  const { apiClient } = useSession();
  const eventApi = useMemo(() => createEventApi(apiClient), [apiClient]);
  const busy = useRef(new Set<string>());

  const toggleInterested = useCallback(
    async (item: FeedItem) => {
      const { event, myRsvp } = item.payload;
      const id = item.sourceId;
      if (!event || busy.current.has(id)) return;
      busy.current.add(id);
      const on = myRsvp === "INTERESTED";
      updatePost(id, {
        payload: withRsvp(item.payload, on ? null : "INTERESTED", {
          interested: Math.max(0, (event.interestedCount ?? 0) + (on ? -1 : 1)),
        }),
      });
      try {
        const saved = on
          ? await eventApi.removeRsvp(id)
          : await eventApi.setRsvp(id, "INTERESTED");
        updatePost(id, { payload: withRsvp(item.payload, saved.status ?? null, saved.counts) });
      } catch (cause) {
        updatePost(id, { payload: item.payload });
        appAlert(
          t("feed.couldNotUpdateInterest"),
          ApiError.isApiError(cause) ? cause.userMessage : t("feed.tryAgain"),
        );
      } finally {
        busy.current.delete(id);
      }
    },
    [eventApi, updatePost],
  );

  /** Picks up an RSVP made on the event's own screen. */
  const refreshEvent = useCallback(
    async (item: FeedItem) => {
      try {
        const detail = await eventApi.eventDetail(item.sourceId);
        updatePost(item.sourceId, {
          payload: withRsvp(item.payload, detail.myRsvp, detail.counts),
        });
      } catch {
        // The row keeps what it showed.
      }
    },
    [eventApi, updatePost],
  );

  return { toggleInterested, refreshEvent };
}
