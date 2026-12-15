/**
 * Plain-words copy for the create / edit event screens: who can see an event
 * for each visibility scope, and what saving as a draft versus publishing does.
 */

import type { VisibilityScope } from "../types/event-types";

/** "Members of Eritreans in Leeds only" — for review rows and confirmations. */
export function visibilitySummary(
  scope: VisibilityScope,
  communityName: string | null | undefined,
  selectedCount = 0,
): string {
  const host = communityName?.trim() || "the organising community";
  switch (scope) {
    case "COMMUNITY":
      return `Members of ${host} only`;
    case "ORIGIN":
      return `Everyone from the same origin country as ${host}, wherever they live now`;
    case "COUNTRY":
      return `Everyone living in the same country as ${host}`;
    case "SELECTED_COMMUNITIES":
      return selectedCount > 1
        ? `Members of the ${selectedCount} communities you picked (${host} included)`
        : `Members of ${host} only`;
  }
}

export const PUBLISH_EXPLANATION =
  "Create event publishes it now: people in your audience can see it, RSVP and, if you set up tickets, buy them.";

export const DRAFT_EXPLANATION =
  "A draft stays private to you. Finish it later from My events, then publish when it's ready.";
