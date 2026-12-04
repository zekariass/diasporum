/**
 * SponsoredCard rendering: logo vs initials fallback, main image with a
 * graceful fallback when it fails to load, CTA and tap behaviour.
 */

import React from "react";
import { fireEvent, render, screen } from "@testing-library/react-native";

import { SponsoredCard } from "@/features/ads/components/sponsored-card";
import type { AdSlot } from "@/features/ads/types/ads-types";

jest.setTimeout(20000);

jest.mock("@/global.css", () => ({}));
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
// The language-picker sheet reads safe-area insets; the card is rendered
// bare in these tests, so return zeros instead of requiring a provider.
jest.mock("react-native-safe-area-context", () => {
  const actual = jest.requireActual("react-native-safe-area-context");
  return {
    ...actual,
    useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
  };
});

// Boosted feed posts load their real engagement row through the feed API.
const mockApiClient = {};
const mockGetPost = jest.fn();
jest.mock("expo-router", () => ({ router: { push: jest.fn() } }));
jest.mock("@/core/session/session-provider", () => ({
  useSession: () => ({ apiClient: mockApiClient, session: null }),
}));
jest.mock("@/features/feed/services/feed-api", () => ({
  createFeedApi: () => ({ getPost: mockGetPost }),
}));

function slot(over: Partial<AdSlot> = {}): AdSlot {
  return {
    serveToken: "tok-1",
    campaignId: "c1",
    creativeId: "cr1",
    placementCode: "FEED_NATIVE",
    communityId: "k1",
    format: "NATIVE_CARD",
    advertiserName: "Abebe Bakery",
    headline: "Fresh injera daily",
    primaryText: "Baked every morning in Leeds.",
    description: "Order for collection",
    callToActionCode: "SHOP_NOW",
    callToActionLabel: "Shop now",
    callToActionUrl: "https://www.abebe.example/order",
    sourceType: null,
    sourceId: null,
    assets: [
      { mediaId: "m1", role: "PRIMARY_IMAGE", displayOrder: 0, url: "https://cdn.example/m1.jpg" },
      { mediaId: "m2", role: "LOGO", displayOrder: 1, url: "https://cdn.example/logo.png" },
    ],
    attributes: {},
    engagementPostId: null,
    ...over,
  };
}

const uriOf = (testID: string) => {
  const source = screen.getByTestId(testID).props.source;
  return Array.isArray(source) ? source[0]?.uri : source?.uri;
};

describe("SponsoredCard", () => {
  it("shows the advertiser logo, main image, copy, link host and CTA", async () => {
    const onPress = jest.fn();
    await render(<SponsoredCard slot={slot()} onPress={onPress} />);

    expect(screen.getByText("Abebe Bakery")).toBeTruthy();
    expect(screen.getByText("Sponsored")).toBeTruthy();
    expect(screen.getByTestId("sponsored-logo")).toBeTruthy();
    expect(screen.queryByTestId("sponsored-logo-fallback")).toBeNull();
    expect(uriOf("sponsored-image")).toBe("https://cdn.example/m1.jpg");
    expect(screen.getByText("Fresh injera daily")).toBeTruthy();
    expect(screen.getByText("abebe.example")).toBeTruthy();
    expect(screen.getByText("Shop now")).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("Sponsored by Abebe Bakery: Fresh injera daily"));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it("falls back to initials without a logo and drops the image frame without an image", async () => {
    await render(<SponsoredCard slot={slot({ assets: [] })} onPress={jest.fn()} />);
    expect(screen.getByTestId("sponsored-logo-fallback")).toBeTruthy();
    expect(screen.getByText("AB")).toBeTruthy();
    expect(screen.queryByTestId("sponsored-image")).toBeNull();
    expect(screen.getByText("Fresh injera daily")).toBeTruthy();
  });

  it("hides a broken image and logo instead of showing empty frames", async () => {
    await render(<SponsoredCard slot={slot()} onPress={jest.fn()} />);
    await fireEvent(screen.getByTestId("sponsored-image"), "error", { nativeEvent: { error: "403" } });
    expect(screen.queryByTestId("sponsored-image")).toBeNull();

    const img = screen.getByTestId("sponsored-logo-image");
    await fireEvent(img, "error", { nativeEvent: { error: "403" } });
    expect(screen.getByTestId("sponsored-logo-fallback")).toBeTruthy();
  });

  it("is not tappable and shows no CTA when there is nowhere to go", async () => {
    const onPress = jest.fn();
    await render(
      <SponsoredCard
        slot={slot({ callToActionUrl: "http://insecure.example", callToActionLabel: null })}
        onPress={onPress}
      />,
    );
    expect(screen.queryByText("Shop now")).toBeNull();
    expect(screen.queryByText("Learn more")).toBeNull();
    await fireEvent.press(screen.getByLabelText("Sponsored by Abebe Bakery: Fresh injera daily"));
    expect(onPress).not.toHaveBeenCalled();
  });

  it("uses the default label for promoted listings", async () => {
    await render(
      <SponsoredCard
        slot={slot({
          callToActionLabel: null,
          callToActionUrl: null,
          sourceType: "SHOP_PRODUCT",
          sourceId: "p1",
        })}
        onPress={jest.fn()}
      />,
    );
    expect(screen.getByText("View")).toBeTruthy();
    expect(screen.queryByText("abebe.example")).toBeNull();
  });
});

describe("SponsoredCard post variant", () => {
  it("renders like a feed post: advertiser, Sponsored label, avatar logo, copy and image", async () => {
    await render(<SponsoredCard slot={slot()} onPress={jest.fn()} variant="post" />);

    expect(screen.getByTestId("sponsored-post")).toBeTruthy();
    expect(screen.getByText("Abebe Bakery")).toBeTruthy();
    expect(screen.getByText("Sponsored")).toBeTruthy();
    expect(screen.getByTestId("sponsored-logo")).toBeTruthy();
    expect(uriOf("sponsored-logo-image")).toBe("https://cdn.example/logo.png");
    expect(screen.getByText("Fresh injera daily")).toBeTruthy();
    expect(screen.getByText("Baked every morning in Leeds.")).toBeTruthy();
    expect(uriOf("sponsored-image")).toBe("https://cdn.example/m1.jpg");
    // Threads-style link card: host and title render as separate lines.
    expect(screen.getByText("abebe.example")).toBeTruthy();
    expect(screen.getByText("Order for collection")).toBeTruthy();
    // A creative without a backing post has nothing to like/reply/save — only Share.
    expect(screen.queryByLabelText("Like")).toBeNull();
    expect(screen.getByLabelText("Share")).toBeTruthy();
  });

  it("falls back to avatar-style initials, and to the initials when the logo fails", async () => {
    await render(<SponsoredCard slot={slot({ assets: [] })} onPress={jest.fn()} variant="post" />);
    expect(screen.getByTestId("sponsored-logo-fallback")).toBeTruthy();
    expect(screen.getByText("AB")).toBeTruthy();
    expect(screen.queryByTestId("sponsored-image")).toBeNull();

    await render(<SponsoredCard slot={slot()} onPress={jest.fn()} variant="post" />);
    await fireEvent(screen.getByTestId("sponsored-logo-image"), "error", {
      nativeEvent: { error: "403" },
    });
    expect(screen.getByTestId("sponsored-logo-fallback")).toBeTruthy();
  });

  it("hides the media frame when the image fails to load", async () => {
    await render(<SponsoredCard slot={slot()} onPress={jest.fn()} variant="post" />);
    await fireEvent(screen.getByTestId("sponsored-image"), "error", {
      nativeEvent: { error: "403" },
    });
    expect(screen.queryByTestId("sponsored-image")).toBeNull();
    expect(screen.getByText("Sponsored")).toBeTruthy();
  });

  it("opens the destination only from the link and the CTA, never from the row", async () => {
    const onPress = jest.fn();
    const s = slot();
    await render(<SponsoredCard slot={s} onPress={onPress} variant="post" />);

    expect(screen.getByTestId("sponsored-cta")).toBeTruthy();
    expect(screen.getByText("Shop now")).toBeTruthy();
    // The row itself is not a tap target (only the link / CTA are), and the
    // share action doesn't open the advertiser.
    expect(screen.queryByRole("button", { name: /^Sponsored by/ })).toBeNull();
    expect(screen.getByTestId("sponsored-post").props.onClick).toBeUndefined();
    await fireEvent.press(screen.getByLabelText("Share"));
    expect(onPress).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByLabelText("Shop now"));
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(onPress).toHaveBeenCalledWith(s);
    await fireEvent.press(screen.getByLabelText("Open abebe.example"));
    expect(onPress).toHaveBeenCalledTimes(2);
  });

  it("opens the image full screen instead of the destination", async () => {
    const onPress = jest.fn();
    await render(<SponsoredCard slot={slot()} onPress={onPress} variant="post" />);
    await fireEvent.press(screen.getByLabelText("View image full screen"));
    expect(onPress).not.toHaveBeenCalled();
    expect(await screen.findByLabelText("Close photo viewer")).toBeTruthy();
  });

  it("shows no link or CTA when there is nowhere to go", async () => {
    const onPress = jest.fn();
    await render(
      <SponsoredCard
        slot={slot({ callToActionUrl: "http://insecure.example", callToActionLabel: null })}
        onPress={onPress}
        variant="post"
      />,
    );
    expect(screen.queryByTestId("sponsored-cta")).toBeNull();
    expect(screen.queryByTestId("sponsored-link")).toBeNull();
    expect(screen.queryByText("Learn more")).toBeNull();
    expect(screen.getByText("Sponsored")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Share"));
    expect(onPress).not.toHaveBeenCalled();
  });

  it("shows the real engagement row on a dedicated creative with a backing post", async () => {
    mockGetPost.mockResolvedValueOnce({
      post: {
        id: "bp1",
        postType: "TEXT",
        communityId: "k1",
        publishedAt: "2026-11-01T00:00:00Z",
        title: null,
        body: "Baked every morning in Leeds.",
        reactionCount: 4,
        commentCount: 1,
        shareCount: 0,
        targetMode: "SINGLE_COMMUNITY",
        ctaLabel: null,
        ctaUrl: null,
      },
      tags: [],
      media: [],
      viewerReaction: null,
      saved: false,
    });
    await render(
      <SponsoredCard slot={slot({ engagementPostId: "bp1" })} onPress={jest.fn()} variant="post" />,
    );

    // Dedicated ads engage like Threads/X ads: like, reply, share, save.
    expect(await screen.findByText("4")).toBeTruthy();
    expect(screen.getByLabelText("1 replies")).toBeTruthy();
    expect(screen.getByLabelText("Like")).toBeTruthy();
    expect(screen.getByLabelText("Share post")).toBeTruthy();
    expect(screen.getByLabelText("Save post")).toBeTruthy();
    expect(mockGetPost).toHaveBeenCalledWith("bp1");
    expect(screen.getByText("Sponsored")).toBeTruthy();
  });

  it("keeps the boosted post's real engagement row for FEED_POST creatives", async () => {
    mockGetPost.mockResolvedValueOnce({
      post: {
        id: "p1",
        postType: "TEXT",
        communityId: "k1",
        publishedAt: "2026-11-01T00:00:00Z",
        title: null,
        body: "Hello",
        reactionCount: 12,
        commentCount: 3,
        shareCount: 0,
        targetMode: "SINGLE_COMMUNITY",
        ctaLabel: null,
        ctaUrl: null,
      },
      tags: [],
      media: [],
      viewerReaction: null,
      saved: false,
    });
    await render(
      <SponsoredCard
        slot={slot({
          sourceType: "FEED_POST",
          sourceId: "p1",
          engagementPostId: "p1",
          callToActionLabel: null,
        })}
        onPress={jest.fn()}
        variant="post"
      />,
    );

    expect(await screen.findByText("12")).toBeTruthy();
    expect(screen.getByLabelText("3 replies")).toBeTruthy();
    expect(mockGetPost).toHaveBeenCalledWith("p1");
    expect(screen.queryByTestId("sponsored-cta")).toBeNull();
    expect(screen.getByText("Sponsored")).toBeTruthy();
  });
});
