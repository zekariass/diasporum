/**
 * A Google ad in the feed reads like a post but is labelled "Ad", shows only
 * the ad's own assets and has no engagement row; nothing shows until it loads.
 */
import React from "react";
import { render, screen } from "@testing-library/react-native";
import * as GoogleAds from "react-native-google-mobile-ads";

import { NetworkAdPost } from "@/features/ads/components/network-ad-post";

jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));

const useNativeAd = GoogleAds.useNativeAd as jest.Mock;
const loaded = {
  advertiser: "Acme Travel",
  headline: "Flights to Addis",
  body: "Fares from £399 this spring.",
  callToAction: "Book now",
  icon: { url: "https://example.test/icon.png", scale: 1 },
  mediaContent: { aspectRatio: 1.5, hasVideoContent: false, duration: 0 },
};

beforeEach(() => useNativeAd.mockReset());

it("renders nothing until an ad has loaded", async () => {
  useNativeAd.mockReturnValue({ status: "loading", nativeAd: null, error: null });
  await render(<NetworkAdPost adUnitId="unit" ready personalised={false} />);
  expect(screen.queryByTestId("network-ad")).toBeNull();

  useNativeAd.mockReturnValue({ status: "no-fill", nativeAd: null, error: {} });
  await render(<NetworkAdPost adUnitId="unit" ready personalised={false} />);
  expect(screen.queryByTestId("network-ad")).toBeNull();
});

it("shows the ad's assets with an Ad label and no engagement buttons", async () => {
  useNativeAd.mockReturnValue({ status: "loaded", nativeAd: loaded, error: null });
  await render(<NetworkAdPost adUnitId="unit" ready personalised={false} />);
  expect(screen.getByTestId("network-ad")).toBeTruthy();
  expect(screen.getByText("Ad")).toBeTruthy();
  expect(screen.getByText("Acme Travel")).toBeTruthy();
  expect(screen.getByText("Flights to Addis")).toBeTruthy();
  expect(screen.getByText("Fares from £399 this spring.")).toBeTruthy();
  expect(screen.getByText("Book now")).toBeTruthy();
  for (const label of ["Like", "Comment", "Reply", "Share", "Save"]) {
    expect(screen.queryByLabelText(label)).toBeNull();
  }
});

it("waits for consent and asks for non-personalised ads unless the member opted in", async () => {
  useNativeAd.mockReturnValue({ status: "idle", nativeAd: null, error: null });
  await render(<NetworkAdPost adUnitId="unit" ready={false} personalised={false} />);
  expect(useNativeAd).toHaveBeenLastCalledWith(
    expect.objectContaining({
      adUnitId: "unit",
      autoLoad: false,
      requestOptions: expect.objectContaining({ requestNonPersonalizedAdsOnly: true }),
    }),
  );
  await render(<NetworkAdPost adUnitId="unit" ready personalised />);
  expect(useNativeAd).toHaveBeenLastCalledWith(
    expect.objectContaining({
      autoLoad: true,
      requestOptions: expect.objectContaining({ requestNonPersonalizedAdsOnly: false }),
    }),
  );
});
