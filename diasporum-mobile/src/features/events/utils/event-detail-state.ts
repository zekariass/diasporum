/**
 * What the event detail's action bar offers in each state of an event. Pure
 * so the rules (RSVP vs waitlist vs closed ...) can be tested directly.
 */

import type { RsvpStatus } from "../types/event-types";
import type { EventPhase } from "./ticket-order-state";

export interface RsvpBarState {
  /** What the bar says on its left: how the viewer stands. */
  headline: string;
  /** Smaller second line (spots left, why it is closed ...). */
  detail: string | null;
  /** Main button; null when nothing can be done. */
  primary: { label: string; target: RsvpStatus | "REMOVE"; tone: "brand" | "outline" } | null;
  /** "Interested" toggle; null when it makes no sense. */
  interested: { selected: boolean } | null;
  tone: "neutral" | "success" | "warning";
}

export function rsvpBarState(args: {
  phase: EventPhase;
  myRsvp: RsvpStatus | null;
  /** Going count has reached the capacity. */
  full: boolean;
  spotsLeft: number | null;
}): RsvpBarState {
  const { phase, myRsvp, full, spotsLeft } = args;
  if (phase === "cancelled") {
    return { headline: "This event was cancelled", detail: null, primary: null, interested: null, tone: "warning" };
  }
  if (phase === "draft") {
    return { headline: "Draft", detail: "Publish the event to open RSVPs.", primary: null, interested: null, tone: "neutral" };
  }
  if (phase === "ended") {
    return { headline: "This event has ended", detail: null, primary: null, interested: null, tone: "neutral" };
  }
  if (phase === "started") {
    return {
      headline: myRsvp === "GOING" ? "You're going" : "This event has started",
      detail: "RSVPs are closed.",
      primary: null,
      interested: null,
      tone: myRsvp === "GOING" ? "success" : "neutral",
    };
  }
  if (myRsvp === "GOING") {
    return {
      headline: "You're going",
      detail: null,
      primary: { label: "Can't go", target: "NOT_GOING", tone: "outline" },
      interested: null,
      tone: "success",
    };
  }
  if (myRsvp === "WAITLISTED") {
    return {
      headline: "You're on the waitlist",
      detail: "You'll get a spot if one opens up.",
      primary: { label: "Leave waitlist", target: "REMOVE", tone: "outline" },
      interested: null,
      tone: "warning",
    };
  }
  const detail = full
    ? "The event is full. Join the waitlist to get a spot if one opens up."
    : spotsLeft !== null
      ? spotsLeft === 1
        ? "1 spot left"
        : `${spotsLeft} spots left`
      : null;
  return {
    headline: myRsvp === "INTERESTED" ? "You're interested" : "Are you going?",
    detail,
    primary: { label: full ? "Join waitlist" : "Going", target: "GOING", tone: "brand" },
    interested: { selected: myRsvp === "INTERESTED" },
    tone: "neutral",
  };
}
