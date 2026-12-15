/**
 * Section grouping for the Saved and My events lists. Past is judged by the
 * event's end (or start when it has none) — an event that began but has not
 * finished is still on — and the lists are ordered for reading: what is next
 * first, what is over last with the most recent on top.
 */

import type { EventItem } from "../types/event-types";
import { eventExpired } from "./event-time";

export type MyEventsRole = "organized" | "participating";

export interface EventSection {
  title: string;
  data: EventItem[];
}

const byStart = (a: EventItem, b: EventItem) =>
  Date.parse(a.event.startsAt) - Date.parse(b.event.startsAt);
const byStartDesc = (a: EventItem, b: EventItem) => byStart(b, a);

const ORDER: Record<MyEventsRole, string[]> = {
  organized: ["Upcoming", "Drafts", "Cancelled", "Past"],
  participating: ["Going", "Interested", "Waitlisted", "Other", "Cancelled", "Past"],
};

const RSVP_SECTION: Record<string, string> = {
  GOING: "Going",
  INTERESTED: "Interested",
  WAITLISTED: "Waitlisted",
};

function build(groups: Map<string, EventItem[]>, order: string[]): EventSection[] {
  return order
    .filter((title) => groups.has(title))
    .map((title) => {
      const rows = (groups.get(title) as EventItem[]).slice();
      return { title, data: rows.sort(title === "Past" ? byStartDesc : byStart) };
    });
}

function groupInto(items: readonly EventItem[], pick: (item: EventItem) => string): Map<string, EventItem[]> {
  const groups = new Map<string, EventItem[]>();
  for (const item of items) {
    const key = pick(item);
    const rows = groups.get(key);
    if (rows) rows.push(item);
    else groups.set(key, [item]);
  }
  return groups;
}

/** Sections for the My events tabs. */
export function groupMyEvents(items: readonly EventItem[], role: MyEventsRole): EventSection[] {
  const cancelled = (i: EventItem) => i.event.cancelledAt !== null;
  const groups = groupInto(items, (item) => {
    if (role === "organized") {
      if (item.event.status === "DRAFT") return "Drafts";
      if (cancelled(item)) return "Cancelled";
      return eventExpired(item.event) ? "Past" : "Upcoming";
    }
    if (cancelled(item)) return "Cancelled";
    if (eventExpired(item.event)) return "Past";
    return RSVP_SECTION[item.myRsvp ?? ""] ?? "Other";
  });
  return build(groups, ORDER[role]);
}

/**
 * Saved events: what is still ahead first (in the order you saved them), then
 * the ones that have ended or were cancelled, so a long saved list does not open
 * on stale events.
 */
export function groupSavedEvents(items: readonly EventItem[]): EventSection[] {
  const ahead: EventItem[] = [];
  const over: EventItem[] = [];
  for (const item of items) {
    (item.event.cancelledAt !== null || eventExpired(item.event) ? over : ahead).push(item);
  }
  const sections: EventSection[] = [];
  if (ahead.length) sections.push({ title: "Coming up", data: ahead });
  if (over.length) sections.push({ title: "Ended or cancelled", data: over });
  return sections;
}
