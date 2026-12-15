/**
 * Paging helper for the organiser's participant list.
 *
 * The participants endpoint filters out blocked people after it pages, so a
 * page can come back shorter than the page size even though more people exist.
 * "Has more" therefore also compares the position against the RSVP count for
 * the selected filter.
 */

import type { ParticipantCounts } from "../types/event-types";

export function participantTotal(filter: string, counts: ParticipantCounts): number {
  switch (filter) {
    case "GOING":
      return counts.going;
    case "INTERESTED":
      return counts.interested;
    case "WAITLISTED":
      return counts.waitlisted;
    case "NOT_GOING":
      return 0;
    default:
      return counts.going + counts.interested + counts.waitlisted;
  }
}

export function participantsHasMore(
  received: number,
  page: number,
  pageSize: number,
  filter: string,
  counts: ParticipantCounts | null | undefined,
): boolean {
  if (received >= pageSize) return true;
  if (!counts) return false;
  return (page + 1) * pageSize < participantTotal(filter, counts);
}
