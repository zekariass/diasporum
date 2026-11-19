import {
  adDestination,
  isSafeExternalUrl,
  logoUrl,
  primaryImageUrl,
} from "@/features/ads/utils/ad-destination";
import type { AdAsset, AdSlot } from "@/features/ads/types/ads-types";

const slot = (over: Partial<AdSlot>): AdSlot =>
  ({
    campaignId: "c",
    creativeId: "cr",
    placementCode: "FEED_NATIVE",
    communityId: "com",
    sourceType: null,
    sourceId: null,
    callToActionUrl: null,
    assets: [],
    ...over,
  }) as AdSlot;

const asset = (role: string, order: number, url: string | null): AdAsset => ({
  mediaId: `${role}-${order}`,
  role,
  displayOrder: order,
  url,
});

describe("adDestination", () => {
  it.each([
    ["PROPERTY_LISTING", "/(app)/properties/s1"],
    ["VEHICLE_LISTING", "/(app)/vehicles/s1"],
    ["JOB_LISTING", "/(app)/jobs/s1"],
    ["BUSINESS_PROFILE", "/(app)/businesses/s1"],
    ["SHOP_PRODUCT", "/(app)/shop/product/s1"],
    ["SERVICE_LISTING", "/(app)/services/providers/s1"],
    ["EVENT", "/(app)/events/s1"],
  ])("routes promoted %s in-app", (sourceType, href) => {
    expect(adDestination(slot({ sourceType, sourceId: "s1" }))).toEqual({
      kind: "route",
      href,
    });
  });

  it.each(["SPARE_BAG_TRAVELLER_JOURNEY", "SPARE_BAG_SENDER_REQUEST"])(
    "falls back to the CTA URL for %s (no in-app screen yet)",
    (sourceType) => {
      expect(
        adDestination(
          slot({ sourceType, sourceId: "s1", callToActionUrl: "https://x.example" }),
        ),
      ).toEqual({ kind: "external", url: "https://x.example" });
    },
  );

  it("prefers the promoted listing over the CTA URL", () => {
    expect(
      adDestination(
        slot({
          sourceType: "JOB_LISTING",
          sourceId: "j1",
          callToActionUrl: "https://example.com",
        }),
      ).kind,
    ).toBe("route");
  });

  it("opens https CTA URLs externally", () => {
    expect(
      adDestination(slot({ callToActionUrl: "https://shop.example.com/x" })),
    ).toEqual({ kind: "external", url: "https://shop.example.com/x" });
  });

  it("refuses non-https or malformed URLs and unknown source types", () => {
    for (const url of [
      "http://example.com",
      "javascript:alert(1)",
      "tel:+44123",
      "not a url",
    ]) {
      expect(adDestination(slot({ callToActionUrl: url }))).toEqual({
        kind: "none",
      });
      expect(isSafeExternalUrl(url)).toBe(false);
    }
    // Boosted feed posts (V50) open the post in-app.
    expect(
      adDestination(slot({ sourceType: "FEED_POST", sourceId: "p1" })),
    ).toEqual({ kind: "route", href: "/(app)/posts/p1" });
  });
});

describe("asset selection", () => {
  it("picks the primary image first, then carousel by order", () => {
    const s = slot({
      assets: [
        asset("CAROUSEL_IMAGE", 2, "https://cdn/c2"),
        asset("CAROUSEL_IMAGE", 1, "https://cdn/c1"),
        asset("PRIMARY_VIDEO", 0, "https://cdn/v"),
        asset("LOGO", 3, "https://cdn/logo"),
      ],
    });
    expect(primaryImageUrl(s)).toBe("https://cdn/c1");
    expect(logoUrl(s)).toBe("https://cdn/logo");
    expect(
      primaryImageUrl(
        slot({
          assets: [
            asset("CAROUSEL_IMAGE", 0, "https://cdn/c0"),
            asset("PRIMARY_IMAGE", 5, "https://cdn/p"),
          ],
        }),
      ),
    ).toBe("https://cdn/p");
  });

  it("skips assets without a resolved URL", () => {
    expect(
      primaryImageUrl(slot({ assets: [asset("PRIMARY_IMAGE", 0, null)] })),
    ).toBeNull();
  });
});
