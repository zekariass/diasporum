import type { DailySeries } from "./types.ts";

/** Turns the backend's daily figures into what a graph draws. */

export const RANGES = [
  { days: 7, label: "7 days", before: "the 7 days before" },
  { days: 30, label: "30 days", before: "the 30 days before" },
  { days: 84, label: "12 weeks", before: "the 12 weeks before" },
] as const;

export type Days = (typeof RANGES)[number]["days"];

export function parseDays(value: unknown): Days {
  return RANGES.find((r) => String(r.days) === value)?.days ?? 30;
}

export function rangeOf(days: Days) {
  return RANGES.find((r) => r.days === days) ?? RANGES[1];
}

export interface ChartPoint {
  value: number;
  /** The value as read out, e.g. "£120.50" or "4 orders". */
  text: string;
  /** Short date under the graph, e.g. "9 Dec". */
  label: string;
  /** Date in the hover note and table, e.g. "9 Dec" or "9 to 15 Dec". */
  period: string;
}

export interface ChartData {
  points: ChartPoint[];
  /** Value at the top line, always at or above the highest column. */
  top: number;
  topLabel: string;
  midLabel: string;
}

const DAY = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const DAY_ONLY = new Intl.DateTimeFormat("en-GB", { day: "numeric", timeZone: "UTC" });

const utc = (date: string) => new Date(`${date}T00:00:00Z`);

function span(from: string, to: string): string {
  const sameMonth = from.slice(0, 7) === to.slice(0, 7);
  return `${(sameMonth ? DAY_ONLY : DAY).format(utc(from))} to ${DAY.format(utc(to))}`;
}

/** Round number at or above `peak` whose half is round too; `unit` is the smallest whole step (100 for pence). */
export function niceTop(peak: number, unit = 1): number {
  for (let scale = unit; ; scale *= 10) {
    for (const step of [2, 4, 6, 8, 10]) {
      if (step * scale >= peak) return step * scale;
    }
  }
}

/** One column per day, or per week for 12 weeks. */
export function chartData(
  series: DailySeries,
  text: (value: number) => string,
  tick: (value: number) => string,
  unit = 1,
): ChartData {
  const size = series.byDay.length > 31 ? 7 : 1;
  const points: ChartPoint[] = [];
  for (let i = 0; i < series.byDay.length; i += size) {
    const part = series.byDay.slice(i, i + size);
    const first = part[0].date;
    const last = part[part.length - 1].date;
    const value = part.reduce((sum, d) => sum + d.value, 0);
    points.push({
      value,
      text: text(value),
      label: DAY.format(utc(first)),
      period: first === last ? DAY.format(utc(first)) : span(first, last),
    });
  }
  const top = niceTop(Math.max(0, ...points.map((p) => p.value)), unit);
  return { points, top, topLabel: tick(top), midLabel: tick(top / 2) };
}
