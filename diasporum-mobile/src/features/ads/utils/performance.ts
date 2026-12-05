/**
 * Periods, chart bars and community breakdown for one campaign's delivery.
 * Days without a server row are shown as zero; nothing is interpolated.
 */
import type { MetricRow } from "../types/advertiser-types";
import { addDaysInput, dateInputInZone, parseDateInput } from "./ad-reporting";

export type PeriodKey = "7d" | "30d" | "all";

export const PERIODS: { key: PeriodKey; label: string }[] = [
  { key: "7d", label: "7 days" },
  { key: "30d", label: "30 days" },
  { key: "all", label: "All time" },
];

/** The metrics endpoint accepts at most this many inclusive days. */
const MAX_DAYS = 366;
const MAX_BARS = 14;

export interface Period {
  from: string;
  to: string;
  /** Start of the equally long period before `from`; null when there is nothing to compare. */
  previousFrom: string | null;
  days: number;
}

function dayCount(from: string, to: string): number {
  const a = parseDateInput(from);
  const b = parseDateInput(to);
  return a && b ? Math.round((b.getTime() - a.getTime()) / 86_400_000) + 1 : 1;
}

/** Dates are anchored to the campaign's timezone, which is how metric rows are bucketed. */
export function periodFor(key: PeriodKey, campaign: { startsAt: string; timezone: string }, now = new Date()): Period {
  const to = dateInputInZone(campaign.timezone, now);
  if (key === "all") {
    const started = dateInputInZone(campaign.timezone, new Date(campaign.startsAt));
    const earliest = addDaysInput(to, -(MAX_DAYS - 1));
    const from = started > to ? to : started < earliest ? earliest : started;
    return { from, to, previousFrom: null, days: dayCount(from, to) };
  }
  const days = key === "7d" ? 7 : 30;
  const from = addDaysInput(to, -(days - 1));
  return { from, to, previousFrom: addDaysInput(from, -days), days };
}

export interface Bar {
  from: string;
  to: string;
  value: number;
  label: string;
}

/** One bar per day, or per equal group of days once there are too many to draw. */
export function impressionBars(rows: MetricRow[], period: Period): Bar[] {
  const perDay = new Map<string, number>();
  for (const row of rows) perDay.set(row.date, (perDay.get(row.date) ?? 0) + row.impressions);
  const size = Math.ceil(period.days / MAX_BARS);
  const bars: Bar[] = [];
  // Grouped from the newest day backwards, so the last bar is always complete.
  for (let end = period.days - 1; end >= 0; end -= size) {
    const start = Math.max(0, end - size + 1);
    let value = 0;
    for (let i = start; i <= end; i += 1) value += perDay.get(addDaysInput(period.from, i)) ?? 0;
    bars.unshift({ from: addDaysInput(period.from, start), to: addDaysInput(period.from, end), value, label: "" });
  }
  const weekly = size === 1 && period.days <= 7;
  return bars.map((bar, index) => {
    const last = index === bars.length - 1;
    // The axis names where it starts and ends, so a grouped last bar shows its final day.
    const date = parseDateInput(!weekly && last ? bar.to : bar.from);
    if (!date) return bar;
    if (weekly) return { ...bar, label: date.toLocaleDateString(undefined, { weekday: "narrow" }) };
    return { ...bar, label: index === 0 || last ? date.toLocaleDateString(undefined, { day: "numeric", month: "short" }) : "" };
  });
}

export interface CommunityDelivery {
  communityId: string;
  impressions: number;
  clicks: number;
}

/** Delivery per viewer community, busiest first. */
export function byCommunity(rows: MetricRow[]): CommunityDelivery[] {
  const totals = new Map<string, CommunityDelivery>();
  for (const row of rows) {
    if (!row.communityId) continue;
    const entry = totals.get(row.communityId) ?? { communityId: row.communityId, impressions: 0, clicks: 0 };
    entry.impressions += row.impressions;
    entry.clicks += Math.max(0, row.clicks - row.invalidClicks);
    totals.set(row.communityId, entry);
  }
  return [...totals.values()].sort((a, b) => b.impressions - a.impressions);
}

export function compact(value: number): string {
  return value >= 10_000 ? `${(value / 1000).toFixed(1).replace(/\.0$/, "")}k` : value.toLocaleString();
}
