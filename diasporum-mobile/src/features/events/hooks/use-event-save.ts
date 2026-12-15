/**
 * Save / un-save an event from a list card: flips the heart at once, rolls it
 * back (with a short toast) if the request fails, and ignores a second tap on
 * the same event while its request is still running so the heart and the server
 * cannot drift apart.
 */

import { useCallback, useRef } from "react";

import { useToast } from "@/shared/components/social/toast";
import type { EventApi } from "../services/event-api";
import type { EventItem } from "../types/event-types";

export function useEventSave(
  eventApi: Pick<EventApi, "saveEvent" | "unsaveEvent">,
  setSaved: (eventId: string, saved: boolean) => void,
  /** Called after a failed request so the screen can restore a row it removed. */
  onFailed?: (eventId: string, saved: boolean) => void,
) {
  const toast = useToast();
  const inFlight = useRef(new Set<string>());
  return useCallback(
    async (eventId: string, saved: boolean) => {
      if (inFlight.current.has(eventId)) return;
      inFlight.current.add(eventId);
      setSaved(eventId, saved);
      try {
        if (saved) await eventApi.saveEvent(eventId);
        else await eventApi.unsaveEvent(eventId);
      } catch {
        setSaved(eventId, !saved);
        onFailed?.(eventId, saved);
        toast.show(saved ? "Couldn't save this event. Try again." : "Couldn't remove it from saved. Try again.");
      } finally {
        inFlight.current.delete(eventId);
      }
    },
    [eventApi, setSaved, onFailed, toast],
  );
}

/** Same row with only its saved flag changed. */
export function withSaved(item: EventItem, saved: boolean): EventItem {
  return item.saved === saved ? item : { ...item, saved };
}
