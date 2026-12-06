/**
 * Day groups for the inbox: Today / Yesterday / This week / Earlier, in the
 * viewer's local time. Input order (newest first) is preserved inside each
 * group, and empty groups are omitted.
 */

import type { NotificationView } from "../types/notification-types";

export type NotificationGroupKey = "today" | "yesterday" | "week" | "earlier";

export interface NotificationSection {
  key: NotificationGroupKey;
  title: string;
  data: NotificationView[];
}

const TITLES: Record<NotificationGroupKey, string> = {
  today: "Today",
  yesterday: "Yesterday",
  week: "This week",
  earlier: "Earlier",
};

const ORDER: NotificationGroupKey[] = ["today", "yesterday", "week", "earlier"];

function startOfDay(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

export function groupKeyFor(createdAt: string, now: Date): NotificationGroupKey {
  const created = new Date(createdAt);
  if (Number.isNaN(created.getTime())) return "earlier";
  const days = Math.round((startOfDay(now) - startOfDay(created)) / 86_400_000);
  if (days <= 0) return "today"; // also clock-skewed "future" items
  if (days === 1) return "yesterday";
  if (days < 7) return "week";
  return "earlier";
}

export function groupNotifications(
  items: NotificationView[],
  now: Date = new Date(),
): NotificationSection[] {
  const buckets: Record<NotificationGroupKey, NotificationView[]> = {
    today: [],
    yesterday: [],
    week: [],
    earlier: [],
  };
  for (const item of items) buckets[groupKeyFor(item.createdAt, now)].push(item);
  return ORDER.filter((key) => buckets[key].length > 0).map((key) => ({
    key,
    title: TITLES[key],
    data: buckets[key],
  }));
}
