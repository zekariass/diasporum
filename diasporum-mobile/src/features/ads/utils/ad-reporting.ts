/**
 * Reporting helpers for advertiser-facing metrics. The backend exposes metrics
 * per campaign only; these helpers combine those real rows for account-level
 * dashboard and analytics views without inventing missing measurements.
 */

import type { AdvertiserApi } from "../services/advertiser-api";
import type { CampaignView, MetricRow } from "../types/advertiser-types";
import { formatMinor } from "./ad-money";

export type DateRangePreset = "7d" | "30d" | "90d" | "custom";

export interface AdDateRange {
  preset: DateRangePreset;
  /** Inclusive YYYY-MM-DD start date. */
  from: string;
  /** Inclusive YYYY-MM-DD end date. */
  to: string;
}

export interface CampaignMetricRow extends MetricRow {
  campaignId: string;
  currencyCode: string;
}

const pad = (n: number) => String(n).padStart(2, "0");

export function dateInput(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function parseDateInput(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return date.getMonth() === Number(match[2]) - 1 && date.getDate() === Number(match[3])
    ? date
    : null;
}

export function addDaysInput(value: string, days: number): string {
  const date = parseDateInput(value);
  if (!date) return value;
  date.setDate(date.getDate() + days);
  return dateInput(date);
}

export function presetDateRange(
  preset: Exclude<DateRangePreset, "custom">,
  now = new Date(),
): AdDateRange {
  const days = preset === "7d" ? 7 : preset === "30d" ? 30 : 90;
  const to = dateInput(now);
  const start = new Date(now);
  start.setDate(start.getDate() - (days - 1));
  return { preset, from: dateInput(start), to };
}

/** YYYY-MM-DD of "today" in an IANA zone — metric rows are bucketed in the
 * campaign timezone, so ranges must be anchored there rather than in the
 * device zone (which can lag up to a day behind and hide the freshest rows). */
export function dateInputInZone(zone: string, at = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(at);
    const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
    return `${get("year")}-${get("month")}-${get("day")}`;
  } catch {
    return dateInput(at);
  }
}

/** Preset range anchored to the campaign timezone's "today". */
export function presetDateRangeInZone(
  preset: Exclude<DateRangePreset, "custom">,
  zone: string,
  now = new Date(),
): AdDateRange {
  const days = preset === "7d" ? 7 : preset === "30d" ? 30 : 90;
  const to = dateInputInZone(zone, now);
  return { preset, from: addDaysInput(to, -(days - 1)), to };
}

export function customDateRange(from: string, to: string): AdDateRange {
  return { preset: "custom", from, to };
}

export function validDateRange(range: AdDateRange): boolean {
  const from = parseDateInput(range.from);
  const to = parseDateInput(range.to);
  if (!from || !to || from > to) return false;
  // AdvertiserAdsController accepts at most 366 inclusive days.
  return to.getTime() - from.getTime() <= 365 * 24 * 60 * 60 * 1000;
}

export function dateRangeLabel(range: AdDateRange): string {
  if (range.preset === "7d") return "Last 7 days";
  if (range.preset === "30d") return "Last 30 days";
  if (range.preset === "90d") return "Last 90 days";
  const fmt = (value: string) => {
    const date = parseDateInput(value);
    return date
      ? date.toLocaleDateString(undefined, { day: "numeric", month: "short" })
      : value;
  };
  return `${fmt(range.from)} – ${fmt(range.to)}`;
}

/** Fetches the selected period for every campaign and annotates rows with ownership/currency. */
export async function loadCampaignMetrics(
  api: AdvertiserApi,
  campaigns: CampaignView[],
  range: AdDateRange,
): Promise<{ rows: CampaignMetricRow[]; failedCampaignIds: string[] }> {
  const results = await Promise.allSettled(
    campaigns.map(async (campaign) => {
      const response = await api.metrics(campaign.id, range.from, range.to);
      return response.items.map((row) => ({
        ...row,
        campaignId: campaign.id,
        currencyCode: campaign.currencyCode,
      }));
    }),
  );
  const rows: CampaignMetricRow[] = [];
  const failedCampaignIds: string[] = [];
  results.forEach((result, index) => {
    if (result.status === "fulfilled") rows.push(...result.value);
    else failedCampaignIds.push(campaigns[index].id);
  });
  return { rows, failedCampaignIds };
}

export function validClicks(row: Pick<MetricRow, "clicks" | "invalidClicks">): number {
  return Math.max(0, row.clicks - row.invalidClicks);
}

export interface MetricsSummary {
  impressions: number;
  clicks: number;
  invalidClicks: number;
  /** Click-through conversions (backend `AdConversionService`); never who converted. */
  conversions: number;
  costByCurrency: Record<string, number>;
  ctr: number | null;
  /** Conversions per valid click (0..1), null with no valid clicks. */
  conversionRate: number | null;
}

/**
 * Conversions per valid click. A conversion can land on a later day than its click, so a
 * short range can show more conversions than clicks; the rate is capped at 100%.
 */
export function conversionRate(conversions: number, validClickCount: number): number | null {
  if (validClickCount <= 0) return null;
  return Math.min(1, conversions / validClickCount);
}

export function summarizeRows(rows: MetricRow[]): MetricsSummary {
  const summary = rows.reduce<MetricsSummary>(
    (acc, row) => {
      acc.impressions += row.impressions;
      acc.clicks += row.clicks;
      acc.invalidClicks += row.invalidClicks;
      acc.conversions += row.conversions ?? 0;
      const currency = (row as Partial<CampaignMetricRow>).currencyCode;
      if (currency) acc.costByCurrency[currency] = (acc.costByCurrency[currency] ?? 0) + row.costMinor;
      return acc;
    },
    { impressions: 0, clicks: 0, invalidClicks: 0, conversions: 0, costByCurrency: {}, ctr: null, conversionRate: null },
  );
  const valid = Math.max(0, summary.clicks - summary.invalidClicks);
  summary.ctr = summary.impressions > 0 ? valid / summary.impressions : null;
  summary.conversionRate = conversionRate(summary.conversions, valid);
  return summary;
}

/**
 * Formats a potentially multi-currency spend total. Returns null when more
 * than one currency is present so callers can avoid implying a single total.
 */
export function formatSingleCurrencySpend(
  costByCurrency: Record<string, number>,
  emptyCurrency?: string,
): string | null {
  const entries = Object.entries(costByCurrency);
  if (entries.length === 0) return emptyCurrency ? formatMinor(0, emptyCurrency) : null;
  if (entries.length !== 1) return null;
  const [[currency, amount]] = entries;
  return formatMinor(amount, currency);
}

export function currencySpendBreakdown(costByCurrency: Record<string, number>): string[] {
  return Object.entries(costByCurrency)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([currency, amount]) => formatMinor(amount, currency));
}

/** Effective cost per 1,000 counted impressions, in minor units (possibly fractional). */
export function effectiveCpmMinor(costMinor: number, impressions: number): number | null {
  return impressions > 0 ? (costMinor * 1000) / impressions : null;
}

/** Sparse rows only: metric dates for which the backend actually returned delivery data. */
export function dailySeries(rows: MetricRow[]) {
  const byDate = new Map<string, MetricRow[]>();
  for (const row of rows) byDate.set(row.date, [...(byDate.get(row.date) ?? []), row]);
  return [...byDate.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, group]) => {
      const summary = summarizeRows(group);
      return {
        date,
        impressions: summary.impressions,
        clicks: Math.max(0, summary.clicks - summary.invalidClicks),
        costMinor: group.reduce((sum, row) => sum + row.costMinor, 0),
      };
    });
}
