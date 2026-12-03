import { ApiError } from "@/core/api/api-error";
import { currencyExponent, formatMinor, fromMinor, toMinor } from "@/features/ads/utils/ad-money";
import { formatCtr, summarizeMetrics } from "@/features/ads/utils/ad-metrics";
import {
  currencySpendBreakdown,
  dailySeries,
  formatSingleCurrencySpend,
  presetDateRange,
  validDateRange,
  type CampaignMetricRow,
} from "@/features/ads/utils/ad-reporting";
import { ADS_ERROR_CODES, friendlyAdsMessage } from "@/features/ads/utils/ads-errors";
import {
  campaignActions,
  canEditCreative,
  filterCampaigns,
} from "@/features/ads/utils/campaign-status";
import type {
  CampaignStatus,
  CreativeView,
  MetricRow,
} from "@/features/ads/types/advertiser-types";

describe("ad money", () => {
  it("converts major ↔ minor units using the currency exponent", () => {
    expect(currencyExponent("GBP")).toBe(2);
    expect(currencyExponent("JPY")).toBe(0);
    expect(toMinor("12.5", "GBP")).toBe(1250);
    expect(toMinor("1,000", "GBP")).toBe(100000);
    expect(toMinor("500", "JPY")).toBe(500);
    expect(toMinor("5.5", "JPY")).toBeNull();
    expect(toMinor("-1", "GBP")).toBeNull();
    expect(toMinor("1.234", "GBP")).toBeNull();
    expect(toMinor("", "GBP")).toBeNull();
    expect(fromMinor(1250, "GBP")).toBe("12.50");
    expect(fromMinor(5, "GBP")).toBe("0.05");
    expect(fromMinor(null, "GBP")).toBe("");
    expect(formatMinor(1250, "GBP")).toContain("12.50");
    expect(formatMinor(null, "GBP")).toBe("—");
  });
});

describe("campaign actions", () => {
  const creative = (status: string) => ({ status }) as CreativeView;
  const actions = (status: CampaignStatus, creatives: CreativeView[] = [], fundedMinor = 0) =>
    campaignActions({ status, creatives, fundedMinor });

  it("drafts can be edited and deleted, and submitted once a live creative exists", () => {
    expect(actions("DRAFT")).toMatchObject({ edit: true, submit: false, delete: true, cancel: true });
    expect(actions("DRAFT", [creative("ARCHIVED")]).submit).toBe(false);
    expect(actions("DRAFT", [creative("DRAFT")]).submit).toBe(true);
    expect(actions("DRAFT", [], 500).delete).toBe(false);
  });

  it("matches the backend transition rules", () => {
    expect(actions("PENDING_REVIEW")).toMatchObject({ withdraw: true, edit: false, submit: false });
    expect(actions("REJECTED", [creative("REJECTED")])).toMatchObject({ edit: true, submit: true, delete: false });
    expect(actions("ACTIVE")).toMatchObject({ pause: true, resume: false });
    expect(actions("BUDGET_EXHAUSTED").pause).toBe(true);
    expect(actions("PAUSED")).toMatchObject({ resume: true, pause: false });
    expect(actions("PENDING_PAYMENT")).toMatchObject({ pause: false, cancel: true, addCreative: true });
    for (const s of ["COMPLETED", "CANCELLED"] as const) {
      expect(Object.values(actions(s)).some(Boolean)).toBe(false);
    }
  });

  it("creatives stay editable until archived or the campaign ends", () => {
    expect(canEditCreative("ACTIVE", "APPROVED")).toBe(true);
    expect(canEditCreative("ACTIVE", "ARCHIVED")).toBe(false);
    expect(canEditCreative("COMPLETED", "APPROVED")).toBe(false);
  });

  it("filters campaigns by lifecycle group", () => {
    const items = (["DRAFT", "ACTIVE", "CANCELLED", "PENDING_PAYMENT"] as const).map((status) => ({ status }));
    expect(filterCampaigns(items, "LIVE").map((c) => c.status)).toEqual(["ACTIVE", "PENDING_PAYMENT"]);
    expect(filterCampaigns(items, "DRAFTS").map((c) => c.status)).toEqual(["DRAFT"]);
    expect(filterCampaigns(items, "ENDED").map((c) => c.status)).toEqual(["CANCELLED"]);
    expect(filterCampaigns(items, "ALL")).toHaveLength(4);
  });
});

describe("metrics", () => {
  const row = (date: string, impressions: number, clicks: number, invalidClicks: number, costMinor: number) =>
    ({ date, impressions, clicks, invalidClicks, costMinor }) as MetricRow;

  it("sums rows per day (newest first) and computes CTR from valid clicks", () => {
    const { totals, daily } = summarizeMetrics([
      row("2026-11-15", 100, 3, 1, 50),
      row("2026-11-16", 200, 4, 0, 100),
      row("2026-11-15", 100, 1, 0, 50),
    ]);
    expect(totals).toEqual({ impressions: 400, clicks: 8, invalidClicks: 1, costMinor: 200, ctr: 7 / 400 });
    expect(daily.map((d) => [d.date, d.impressions])).toEqual([
      ["2026-11-16", 200],
      ["2026-11-15", 200],
    ]);
    expect(summarizeMetrics([]).totals.ctr).toBeNull();
    expect(formatCtr(7 / 400)).toBe("1.75%");
    expect(formatCtr(null)).toBe("—");
  });
});

describe("friendlyAdsMessage", () => {
  const err = (code: string, status = 400) => ApiError.fromHttpResponse(status, { code, message: code });

  it("maps known codes and never shows the raw code", () => {
    for (const code of ADS_ERROR_CODES) {
      const msg = friendlyAdsMessage(err(code), "fallback");
      expect(msg).not.toContain(code);
      expect(msg).not.toBe("fallback");
    }
  });

  it("falls back for unknown codes and non-API errors", () => {
    expect(friendlyAdsMessage(err("SOMETHING_NEW"), "fallback")).toBe("fallback");
    expect(friendlyAdsMessage(new Error("boom"), "fallback")).toBe("fallback");
    expect(friendlyAdsMessage(err("SOMETHING_NEW", 403), "fallback")).toMatch(/permission/);
  });
});

describe("ad reporting", () => {
  const row = (over: Partial<CampaignMetricRow>): CampaignMetricRow => ({
    date: "2026-11-17",
    creativeId: null,
    placementCode: null,
    communityId: null,
    impressions: 0,
    clicks: 0,
    invalidClicks: 0,
    costMinor: 0,
    campaignId: "c1",
    currencyCode: "GBP",
    ...over,
  });

  it("keeps mixed-currency spend separate instead of inventing one total", () => {
    const cost = { GBP: 1250, USD: 500 };
    expect(formatSingleCurrencySpend(cost)).toBeNull();
    expect(currencySpendBreakdown(cost)).toHaveLength(2);
    expect(formatSingleCurrencySpend({ GBP: 1250 })).toContain("12.50");
  });

  it("builds sparse daily series and subtracts invalid clicks", () => {
    expect(dailySeries([
      row({ date: "2026-11-17", impressions: 100, clicks: 4, invalidClicks: 1, costMinor: 50 }),
      row({ date: "2026-11-17", impressions: 50, clicks: 2, invalidClicks: 0, costMinor: 25 }),
    ])).toEqual([{ date: "2026-11-17", impressions: 150, clicks: 5, costMinor: 75 }]);
  });

  it("accepts presets and rejects ranges over the backend maximum", () => {
    const range = presetDateRange("7d", new Date(2026, 10, 17));
    expect(range).toEqual({ preset: "7d", from: "2026-11-11", to: "2026-11-17" });
    expect(validDateRange(range)).toBe(true);
    expect(validDateRange({ preset: "custom", from: "2025-01-01", to: "2026-02-01" })).toBe(false);
  });
});
