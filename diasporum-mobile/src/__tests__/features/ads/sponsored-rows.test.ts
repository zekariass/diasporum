import {
  interleaveSponsored,
  LIST_EVERY,
  LIST_FIRST_AFTER,
} from "@/features/ads/utils/sponsored-rows";
import type { AdSlot } from "@/features/ads/types/ads-types";

const ad = (n: number): AdSlot =>
  ({
    campaignId: `c${n}`,
    creativeId: `cr${n}`,
    placementCode: "FEED_NATIVE",
    communityId: "com",
    assets: [],
  }) as unknown as AdSlot;

const items = (n: number) => Array.from({ length: n }, (_, i) => `p${i}`);
const layout = (rows: ReturnType<typeof interleaveSponsored<string>>) =>
  rows.map((r) => (r.kind === "ad" ? `AD:${r.slot.campaignId}` : r.item));

describe("interleaveSponsored", () => {
  it("places the first ad after 3 items, then every 8", () => {
    const rows = interleaveSponsored(items(20), [ad(1), ad(2), ad(3)], (s) => s);
    const out = layout(rows);
    expect(out.indexOf("AD:c1")).toBe(3);
    expect(out.indexOf("AD:c2")).toBe(12); // 11 items + 1 ad before it
    expect(out.indexOf("AD:c3")).toBe(21); // 19 items + 2 ads before it
    expect(rows.filter((r) => r.kind === "content")).toHaveLength(20);
  });

  it("never ends a long list with an ad", () => {
    const out = layout(interleaveSponsored(items(11), [ad(1), ad(2)], (s) => s));
    expect(out.indexOf("AD:c1")).toBe(3);
    expect(out).not.toContain("AD:c2"); // slot 2 would fall after the last item
    expect(out[out.length - 1]).toBe("p10");
  });

  it("shows one ad after the last item of a short list", () => {
    expect(layout(interleaveSponsored(items(1), [ad(1), ad(2)], (s) => s))).toEqual([
      "p0",
      "AD:c1",
    ]);
    expect(layout(interleaveSponsored(items(3), [ad(1)], (s) => s))).toEqual([
      "p0",
      "p1",
      "p2",
      "AD:c1",
    ]);
    expect(layout(interleaveSponsored(items(4), [ad(1)], (s) => s))).toEqual([
      "p0",
      "p1",
      "p2",
      "AD:c1",
      "p3",
    ]);
  });

  it("shows no ads in an empty list", () => {
    expect(interleaveSponsored([], [ad(1)], (s: string) => s)).toEqual([]);
  });

  it("returns content unchanged with no ads", () => {
    expect(layout(interleaveSponsored(items(10), [], (s) => s))).toEqual(
      items(10),
    );
  });

  it("uses unique keys for ads and content", () => {
    const rows = interleaveSponsored(items(20), [ad(1), ad(2)], (s) => s);
    const keys = rows.map((r) => r.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).toContain("ad:c1:cr1");
  });

  it("honours custom spacing", () => {
    const out = layout(
      interleaveSponsored(items(6), [ad(1), ad(2)], (s) => s, {
        firstAfter: 1,
        every: 2,
      }),
    );
    expect(out).toEqual(["p0", "AD:c1", "p1", "p2", "AD:c2", "p3", "p4", "p5"]);
  });

  it("uses the sparser list cadence on browse screens", () => {
    const out = layout(
      interleaveSponsored(items(16), [ad(1), ad(2)], (s) => s, {
        firstAfter: LIST_FIRST_AFTER,
        every: LIST_EVERY,
      }),
    );
    expect(out.indexOf("AD:c1")).toBe(4);
    expect(out.indexOf("AD:c2")).toBe(15); // 14 items + 1 ad before it
  });

  it("leaves a list untouched when there are no ads", () => {
    expect(layout(interleaveSponsored(items(5), [], (s) => s))).toEqual(items(5));
  });
});
