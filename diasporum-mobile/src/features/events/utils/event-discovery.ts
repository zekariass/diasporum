/**
 * Pure helpers behind the Discover screen: the viewer's date windows, the
 * applied-filter chips and the empty-state copy. Kept out of the screen so they
 * can be tested without rendering.
 */

import type { EventFilterSelection, DateFilter } from "../components/event-filter-drawer";

/** Instant bounds for the server-side date filter (`from` / `to`, ISO-8601). */
export interface DateWindow {
  from?: string;
  to?: string;
}

function endOfDay(d: Date): Date {
  const end = new Date(d);
  end.setHours(23, 59, 59, 999);
  return end;
}

/**
 * The viewer's own calendar, not the event's: "Today" runs to the viewer's
 * midnight and "This weekend" is the coming Saturday and Sunday (today's, when
 * it already is the weekend). The lower bound is never in the past — events that
 * already ended are not listed — so a window that has started begins at `now`.
 */
export function dateWindow(filter: DateFilter, now: Date = new Date()): DateWindow {
  if (filter === "ANY") return {};
  let from = new Date(now);
  let to: Date;
  if (filter === "TODAY") {
    to = endOfDay(now);
  } else if (filter === "WEEKEND") {
    const day = now.getDay(); // 0 Sunday … 6 Saturday
    const saturday = new Date(now);
    saturday.setHours(0, 0, 0, 0);
    if (day === 0) saturday.setDate(saturday.getDate() - 1);
    else saturday.setDate(saturday.getDate() + (6 - day));
    const sunday = new Date(saturday);
    sunday.setDate(sunday.getDate() + 1);
    to = endOfDay(sunday);
    if (saturday.getTime() > from.getTime()) from = saturday;
  } else if (filter === "NEXT7") {
    to = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
  } else {
    to = endOfDay(now);
    to.setMonth(to.getMonth() + 1, 0);
  }
  return { from: from.toISOString(), to: to.toISOString() };
}

export const DATE_LABEL: Record<Exclude<DateFilter, "ANY">, string> = {
  TODAY: "Today",
  WEEKEND: "This weekend",
  NEXT7: "Next 7 days",
  MONTH: "This month",
};

/** The date windows offered as one-tap chips; "This month" lives in the drawer. */
export const QUICK_DATES: readonly Exclude<DateFilter, "ANY" | "MONTH">[] = ["TODAY", "WEEKEND", "NEXT7"];

export type AppliedFilterKey = "scope" | "mode" | "date";

export interface AppliedFilterChip {
  key: AppliedFilterKey;
  label: string;
  removeLabel: string;
}

/**
 * Removable chips for the filters that have no chip of their own in the quick
 * row (audience, format and the month window). Dates, free and categories are
 * toggled in place.
 */
export function appliedFilterChips(filters: EventFilterSelection): AppliedFilterChip[] {
  const chips: AppliedFilterChip[] = [];
  if (filters.scope !== "ALL") {
    const label = filters.scope === "COMMUNITY" ? "My communities" : "Country-wide";
    chips.push({ key: "scope", label, removeLabel: `Remove ${label} filter` });
  }
  if (filters.mode !== "ALL") {
    const label = filters.mode === "IN_PERSON" ? "In person" : "Online";
    chips.push({ key: "mode", label, removeLabel: `Remove ${label} filter` });
  }
  if (filters.date === "MONTH") {
    chips.push({ key: "date", label: DATE_LABEL.MONTH, removeLabel: `Remove ${DATE_LABEL.MONTH} filter` });
  }
  return chips;
}

export interface DiscoverEmptyCopy {
  icon: "calendar-outline" | "search-outline" | "people-outline";
  title: string;
  message: string;
  /** Offer "Show all communities" (the picked community may simply be quiet). */
  showAllCommunities: boolean;
  /** Offer "Clear filters" (something is narrowing the list). */
  showClear: boolean;
}

/** Friendly, specific copy for an empty Discover list. */
export function discoverEmptyCopy({
  query,
  communityName,
  filtered,
}: {
  query: string;
  communityName?: string | null;
  /** Any filter other than search and community is on. */
  filtered: boolean;
}): DiscoverEmptyCopy {
  if (query) {
    return {
      icon: "search-outline",
      title: `No events match “${query}”`,
      message: "Check the spelling, try a shorter word, or clear the search.",
      showAllCommunities: communityName != null,
      showClear: true,
    };
  }
  if (filtered) {
    return {
      icon: "calendar-outline",
      title: "No events match these filters",
      message: "Try a wider date range or remove a filter to see more.",
      showAllCommunities: communityName != null,
      showClear: true,
    };
  }
  if (communityName) {
    return {
      icon: "people-outline",
      title: `No upcoming events in ${communityName}`,
      message: "Nothing is planned there yet. Show all your communities, or host the first one.",
      showAllCommunities: true,
      showClear: false,
    };
  }
  return {
    icon: "calendar-outline",
    title: "No upcoming events yet",
    message: "Events from your communities and your country will show up here. Host one to get things started.",
    showAllCommunities: false,
    showClear: false,
  };
}
