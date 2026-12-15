/**
 * Event discovery filter model (date window, format, visibility scope,
 * single category — the API takes one categoryId). The filter UI itself now
 * lives in the Events feature's right drawer (events-right-drawer.tsx); the
 * old local left EventFilterDrawer was migrated there.
 */

import type { EventMode, VisibilityScope } from "../types/event-types";

export type ScopeFilter = "ALL" | VisibilityScope;
export type ModeFilter = "ALL" | EventMode;
export type DateFilter = "ANY" | "TODAY" | "WEEKEND" | "NEXT7" | "MONTH";

export interface EventFilterSelection {
  scope: ScopeFilter;
  mode: ModeFilter;
  date: DateFilter;
  categoryId: string | null;
}

export const EMPTY_FILTER_SELECTION: EventFilterSelection = {
  scope: "ALL",
  mode: "ALL",
  date: "ANY",
  categoryId: null,
};

export function activeFilterCount(sel: EventFilterSelection): number {
  return (
    (sel.scope !== "ALL" ? 1 : 0) +
    (sel.mode !== "ALL" ? 1 : 0) +
    (sel.date !== "ANY" ? 1 : 0) +
    (sel.categoryId !== null ? 1 : 0)
  );
}

export const DATE_OPTIONS: [DateFilter, string][] = [
  ["ANY", "Any day"],
  ["TODAY", "Today"],
  ["WEEKEND", "This weekend"],
  ["NEXT7", "Next 7 days"],
  ["MONTH", "This month"],
];
export const MODE_OPTIONS: [ModeFilter, string][] = [
  ["ALL", "Any format"],
  ["IN_PERSON", "In person"],
  ["ONLINE_EXTERNAL", "Online"],
];
export const SCOPE_OPTIONS: [ScopeFilter, string][] = [
  ["ALL", "All events"],
  ["COMMUNITY", "My communities"],
  ["COUNTRY", "Country-wide"],
];
