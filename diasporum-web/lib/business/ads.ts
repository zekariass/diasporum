import type { CampaignView, CreativeView, TargetDimension } from "../ads/types.ts";
import { currencyExponent } from "./currency.ts";
import { money, plural } from "./format.ts";
import type { StatusLook } from "./labels.ts";
import type { AdMetricRow, DailySeries } from "./types.ts";

/** What the ads pages say about a campaign. */

/** What can be advertised here. `placements`: where the app shows such an ad. */
export const AD_KINDS = [
  {
    kind: "product", type: "SHOP_PRODUCT", noun: "product", label: "Product", title: "A product", detail: "Send people to something in your shop",
    choose: "Choose product", placements: ["FEED_NATIVE", "MARKETPLACE_NATIVE"],
    shown: "In the home feed and the shop", buttons: ["SHOP_NOW", "VIEW_PRODUCT", "GET_OFFER", "LEARN_MORE"],
  },
  {
    kind: "event", type: "EVENT", noun: "event", label: "Event", title: "An event", detail: "Sell more tickets",
    choose: "Choose event", placements: ["FEED_NATIVE", "EVENTS_NATIVE"],
    shown: "In the home feed and among the events", buttons: ["VIEW_EVENT", "BOOK_NOW", "LEARN_MORE"],
  },
  {
    kind: "business", type: "BUSINESS_PROFILE", noun: "business", label: "Business", title: "Your business", detail: "Bring people to your directory profile",
    choose: "Use profile", placements: ["FEED_NATIVE"],
    shown: "In the home feed", buttons: ["LEARN_MORE", "CONTACT_US", "BOOK_NOW"],
  },
  {
    kind: "post", type: "FEED_POST", noun: "post", label: "Post", title: "A post", detail: "Show one of your posts to more people",
    choose: "Choose post", placements: ["FEED_NATIVE"],
    shown: "In the home feed", buttons: ["LEARN_MORE"],
  },
] as const;

export type AdKind = (typeof AD_KINDS)[number];

/** Posts belong to a person, so a business account can't advertise one. */
export const adKinds = (personal: boolean): AdKind[] => AD_KINDS.filter((k) => personal || k.kind !== "post");
export const kindOfType = (type: string | null): AdKind | undefined => AD_KINDS.find((k) => k.type === type);

export const adMoney = (amountMinor: number, currencyCode: string) =>
  money({ amountMinor, currencyCode, exponent: currencyExponent(currencyCode) });

const STATUS: Record<string, StatusLook> = {
  DRAFT: { label: "Draft", tone: "grey" },
  PENDING_REVIEW: { label: "In review", tone: "violet" },
  REJECTED: { label: "Not approved", tone: "red" },
  PENDING_PAYMENT: { label: "Approved", tone: "amber" },
  ACTIVE: { label: "Running", tone: "green" },
  PAUSED: { label: "Paused", tone: "grey" },
  BUDGET_EXHAUSTED: { label: "Budget used up", tone: "amber" },
  COMPLETED: { label: "Finished", tone: "grey" },
  CANCELLED: { label: "Stopped", tone: "grey" },
};

export function campaignStatus(c: { status: string; startsAt: string }, now: Date): StatusLook {
  if (c.status === "ACTIVE" && new Date(c.startsAt) > now) return { label: "Starts soon", tone: "green" };
  return STATUS[c.status] ?? { label: c.status, tone: "grey" };
}

/** What the whole campaign costs at most: its budget, or its fixed fee. */
export function campaignBudget(c: Pick<CampaignView, "chargeModel" | "fixedFeeAmountMinor" | "budgetLimitMinor">): number | null {
  return c.chargeModel === "FLAT" ? c.fixedFeeAmountMinor : c.budgetLimitMinor;
}

/** Whether there is, or was, anything to count. */
export const hasRun = (c: Pick<CampaignView, "totalImpressions" | "totalClicks" | "totalSpendMinor">) =>
  c.totalImpressions > 0 || c.totalClicks > 0 || c.totalSpendMinor > 0;

/** "3.0% of views"; null without views. */
export function clickShare(c: Pick<CampaignView, "totalImpressions" | "totalClicks">): string | null {
  return c.totalImpressions > 0 ? `${((c.totalClicks / c.totalImpressions) * 100).toFixed(1)}% of views` : null;
}

export function priceText(c: Pick<CampaignView, "chargeModel" | "bidAmountMinor" | "fixedFeeAmountMinor" | "currencyCode">): string {
  if (c.chargeModel === "FLAT") return c.fixedFeeAmountMinor === null ? "Fixed" : `${adMoney(c.fixedFeeAmountMinor, c.currencyCode)} for the whole time`;
  if (c.bidAmountMinor === null) return "";
  return `${adMoney(c.bidAmountMinor, c.currencyCode)} per ${c.chargeModel === "CPC" ? "click" : "1,000 views"}`;
}

/** The ad itself: the first one that wasn't taken away. */
export const liveCreatives = (c: Pick<CampaignView, "creatives">): CreativeView[] => c.creatives.filter((cr) => cr.status !== "ARCHIVED");

// ---------------------------------------------------------------- who sees it

interface Target {
  dimension: TargetDimension;
  mode: string;
  communityId: string | null;
  countryId: string | null;
}

/** Ids whose names `audienceText` needs, the first two of each kind being enough. */
export function audiencePlaces(targets: readonly Target[]): { communities: string[]; countries: string[] } {
  const wanted = (d: TargetDimension) =>
    targets.filter((t) => t.mode === "INCLUDE" && t.dimension === d).flatMap((t) => t.communityId ?? t.countryId ?? []).slice(0, 2);
  return { communities: wanted("COMMUNITY"), countries: [...wanted("ORIGIN_COUNTRY"), ...wanted("DESTINATION_COUNTRY")] };
}

/** "United Kingdom" → "the United Kingdom". */
export const inCountry = (name: string) => (/^(United|Netherlands|Philippines|Gambia|Bahamas|Maldives|Comoros|Seychelles|Dominican|Central African)/.test(name) ? `the ${name}` : name);

/** "Everyone from Ethiopia", "Ethiopians in the UK and 2 more", or both when people must match each of them. */
export function audienceText(targets: readonly Target[], names: ReadonlyMap<string, string>): string {
  const list = (d: TargetDimension, unknown: string, word: (name: string) => string) => {
    const ids = targets.filter((t) => t.mode === "INCLUDE" && t.dimension === d).map((t) => names.get(t.communityId ?? t.countryId ?? ""));
    if (ids.length === 0) return null;
    const shown = ids.slice(0, 2).map((n) => (n ? word(n) : unknown));
    if (ids.length > 2) return `${shown[0]} and ${ids.length - 1} more`;
    return shown.join(" and ");
  };
  const communities = list("COMMUNITY", "a community", (n) => n);
  const from = list("ORIGIN_COUNTRY", "another country", inCountry);
  const living = list("DESTINATION_COUNTRY", "another country", inCountry);
  const people = [from && `from ${from}`, living && (from ? `living in ${living}` : `in ${living}`)].filter(Boolean).join(", ");
  const text = [communities, people && (communities ? `only people ${people}` : `Everyone ${people}`)].filter(Boolean).join(", ");
  return text || "Not chosen yet";
}

// ---------------------------------------------------------------- graphs of one campaign

const shift = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** The days to ask for: as many again before, to compare with. */
export function metricRange(days: number, timezone: string, now: Date): { from: string; to: string } {
  const to = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  return { from: shift(to, 1 - 2 * days), to };
}

/** Adds the rows of a day together, with a zero for days without any. */
export function metricSeries(rows: readonly AdMetricRow[], days: number, to: string, value: (row: AdMetricRow) => number): DailySeries {
  const byDate = new Map<string, number>();
  for (const row of rows) byDate.set(row.date, (byDate.get(row.date) ?? 0) + value(row));
  const all = Array.from({ length: 2 * days }, (_, i) => shift(to, i + 1 - 2 * days)).map((date) => ({ date, value: byDate.get(date) ?? 0 }));
  const sum = (part: typeof all) => part.reduce((s, d) => s + d.value, 0);
  return { total: sum(all.slice(days)), previousTotal: sum(all.slice(0, days)), byDay: all.slice(days) };
}

// ---------------------------------------------------------------- what money buys

/** Thousands of views, or clicks, that an amount pays for; null for a fixed fee. */
export function amountBuys(amountMinor: number, chargeModel: string, rateMinor: number | null): string | null {
  if (!rateMinor || chargeModel === "FLAT") return null;
  const n = Math.floor((amountMinor * (chargeModel === "CPC" ? 1 : 1000)) / rateMinor);
  return `About ${plural(n, chargeModel === "CPC" ? "click" : "view")}`;
}

/** The same limits as the backend sets on payments from the website. */
export function amountLimits(chargeModel: string, rateMinor: number): { min: number; max: number } {
  return chargeModel === "CPC" ? { min: rateMinor * 10, max: rateMinor * 100_000 } : { min: rateMinor, max: rateMinor * 10_000 };
}

/** Amounts to choose from: 5,000, 10,000 and 20,000 views' worth, and what was planned. */
export function amountChoices(chargeModel: string, rateMinor: number | null, limits: { min: number; max: number }, planned = 0): number[] {
  if (!rateMinor || limits.min >= limits.max) return [limits.max];
  const usual = (chargeModel === "CPC" ? [50, 100, 200] : [5, 10, 20]).map((n) => n * rateMinor);
  const all = new Set(planned >= limits.min ? [...usual, planned] : usual);
  return [...all].filter((a) => a >= limits.min && a <= limits.max).sort((a, b) => a - b);
}
