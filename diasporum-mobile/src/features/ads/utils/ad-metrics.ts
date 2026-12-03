/**
 * Aggregates per-day/per-creative/per-placement metric rows into the totals
 * and daily series shown on the campaign screen.
 */

import type { MetricRow } from "../types/advertiser-types";

export interface MetricTotals {
  impressions: number;
  clicks: number;
  invalidClicks: number;
  costMinor: number;
  /** Click-through rate as a fraction (0..1), null with no impressions. */
  ctr: number | null;
}

export interface DailyMetric extends MetricTotals {
  date: string;
}

function totalsOf(rows: MetricRow[]): MetricTotals {
  const t = rows.reduce(
    (acc, r) => ({
      impressions: acc.impressions + r.impressions,
      clicks: acc.clicks + r.clicks,
      invalidClicks: acc.invalidClicks + r.invalidClicks,
      costMinor: acc.costMinor + r.costMinor,
    }),
    { impressions: 0, clicks: 0, invalidClicks: 0, costMinor: 0 },
  );
  // Invalid clicks are recorded inside `clicks`; CTR counts only valid ones.
  const valid = Math.max(0, t.clicks - t.invalidClicks);
  return { ...t, ctr: t.impressions > 0 ? valid / t.impressions : null };
}

export function summarizeMetrics(rows: MetricRow[]): {
  totals: MetricTotals;
  daily: DailyMetric[];
} {
  const byDate = new Map<string, MetricRow[]>();
  for (const r of rows) byDate.set(r.date, [...(byDate.get(r.date) ?? []), r]);
  const daily = [...byDate.entries()]
    .sort(([a], [b]) => (a < b ? 1 : a > b ? -1 : 0))
    .map(([date, group]) => ({ date, ...totalsOf(group) }));
  return { totals: totalsOf(rows), daily };
}

export function formatCtr(ctr: number | null): string {
  return ctr === null ? "—" : `${(ctr * 100).toFixed(ctr < 0.1 ? 2 : 1)}%`;
}
