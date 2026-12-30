/**
 * Google ads in the feed: which ad unit a build uses, starting the SDK only
 * after consent, and members' ads taking the first slots.
 */
import * as GoogleAds from "react-native-google-mobile-ads";

import { nativeAdUnitId, TEST_NATIVE_UNITS } from "@/features/ads/network/admob-units";
import { resetNetworkAdsForTests, startNetworkAds } from "@/features/ads/network/admob-sdk";
import { interleaveAds } from "@/features/ads/utils/sponsored-rows";

const consent = GoogleAds.AdsConsent.gatherConsent as jest.Mock;

describe("nativeAdUnitId", () => {
  const real = "ca-app-pub-1234567890123456/1234567890";

  it("uses the configured unit for the platform", () => {
    expect(nativeAdUnitId({ os: "android", dev: false, android: ` ${real} ` })).toBe(real);
    expect(nativeAdUnitId({ os: "ios", dev: false, ios: real, android: undefined })).toBe(real);
  });

  it("falls back to Google's test unit in development only", () => {
    expect(nativeAdUnitId({ os: "ios", dev: true, ios: "" })).toBe(TEST_NATIVE_UNITS.ios);
    expect(nativeAdUnitId({ os: "android", dev: true, android: "not-a-unit" })).toBe(TEST_NATIVE_UNITS.android);
    expect(nativeAdUnitId({ os: "android", dev: false, android: "" })).toBeNull();
    expect(nativeAdUnitId({ os: "web", dev: true })).toBeNull();
  });
});

describe("startNetworkAds", () => {
  beforeEach(() => {
    resetNetworkAdsForTests();
    consent.mockReset();
  });

  it("asks for consent once, then starts", async () => {
    consent.mockResolvedValue({ canRequestAds: true });
    await expect(startNetworkAds()).resolves.toBe(true);
    await expect(startNetworkAds()).resolves.toBe(true);
    expect(consent).toHaveBeenCalledTimes(1);
  });

  it("stays off when Google may not request ads", async () => {
    consent.mockResolvedValue({ canRequestAds: false });
    await expect(startNetworkAds()).resolves.toBe(false);
  });

  it("tries again after a failure", async () => {
    consent.mockRejectedValueOnce(new Error("offline")).mockResolvedValue({ canRequestAds: true });
    await expect(startNetworkAds()).resolves.toBe(false);
    await expect(startNetworkAds()).resolves.toBe(true);
    expect(consent).toHaveBeenCalledTimes(2);
  });
});

describe("interleaveAds", () => {
  it("fills slots in order: members' ads first, Google ads after", () => {
    const posts = Array.from({ length: 24 }, (_, i) => `p${i}`);
    const rows = interleaveAds(posts, ["member", "google-1", "google-2"], (p) => p, (a) => ({ kind: a }));
    const order = rows.map((r) => ("item" in r ? r.item : r.kind));
    expect(order.indexOf("member")).toBe(3);
    expect(order.indexOf("google-1")).toBe(12);
    expect(order.indexOf("google-2")).toBe(21);
  });
});
