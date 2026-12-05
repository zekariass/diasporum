import type { MetricRow } from "@/features/ads/types/advertiser-types";
import { byCommunity, impressionBars, periodFor } from "@/features/ads/utils/performance";

const campaign = { startsAt: "2026-09-01T00:00:00Z", timezone: "Europe/London" };
const now = new Date("2026-12-05T12:00:00Z");
const row = (date: string, impressions: number, communityId: string | null = "a", clicks = 0, invalidClicks = 0) =>
  ({ date, impressions, clicks, invalidClicks, communityId, costMinor: 0 }) as MetricRow;

describe("campaign performance periods", () => {
  it("compares a week or a month with the one before it", () => {
    expect(periodFor("7d", campaign, now)).toEqual({ from: "2026-11-29", to: "2026-12-05", previousFrom: "2026-11-22", days: 7 });
    expect(periodFor("30d", campaign, now).previousFrom).toBe("2026-10-07");
    expect(periodFor("all", campaign, now)).toMatchObject({ from: "2026-09-01", previousFrom: null });
  });

  it("draws a bar a day, zero where nothing was delivered", () => {
    const bars = impressionBars([row("2026-12-05", 40), row("2026-12-05", 2), row("2026-11-29", 7)], periodFor("7d", campaign, now));
    expect(bars.map((b) => b.value)).toEqual([7, 0, 0, 0, 0, 0, 42]);
  });

  it("groups long periods and keeps every impression", () => {
    const bars = impressionBars([row("2026-09-01", 5), row("2026-12-05", 3)], periodFor("all", campaign, now));
    expect(bars.length).toBeLessThanOrEqual(14);
    expect(bars.reduce((sum, b) => sum + b.value, 0)).toBe(8);
    expect(bars.at(-1)!.to).toBe("2026-12-05");
    expect(bars.at(-1)!.label).toBe(new Date(2026, 11, 5).toLocaleDateString(undefined, { day: "numeric", month: "short" }));
  });

  it("ranks communities by delivery and leaves out invalid clicks", () => {
    expect(byCommunity([row("2026-12-05", 5, "a"), row("2026-12-05", 9, "b", 4, 1), row("2026-12-05", 1, null)]))
      .toEqual([{ communityId: "b", impressions: 9, clicks: 3 }, { communityId: "a", impressions: 5, clicks: 0 }]);
  });
});
