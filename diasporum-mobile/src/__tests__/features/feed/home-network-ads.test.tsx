/**
 * Home: feed slots the server marks for Google ads become Google ad rows
 * between posts, after members' ads; filtered views get none.
 */
import React from "react";
import { render, screen, waitFor } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import HomeFeedScreen from "@/features/feed/screens/home-feed-screen";
import type { FeedItem } from "@/features/feed/types/feed-types";

const at = (min: number) => new Date(Date.UTC(2026, 11, 30, 12, min)).toISOString();
const post = (id: string, min: number) =>
  ({
    itemId: `FEED_POST:${id}`,
    contentType: "GENERAL",
    sourceId: id,
    communityId: "community-1",
    publishedAt: at(min),
    body: `body ${id}`,
    author: { id: `u-${id}`, displayName: `Author ${id}`, username: id, avatarMediaId: null },
    payload: {},
  }) as unknown as FeedItem;

const mockFeed = {
  items: [] as FeedItem[],
  mode: "LATEST" as string,
  categories: [],
  categoryId: null,
  postType: null,
  loading: false,
  refreshing: false,
  loadingMore: false,
  hasMore: false,
  error: null,
  peekNewer: jest.fn(),
  refresh: jest.fn(),
  loadMore: jest.fn(),
  setMode: jest.fn(),
  setCategory: jest.fn(),
  setPostType: jest.fn(),
  updatePost: jest.fn(),
  deletePost: jest.fn(),
  react: jest.fn(),
  toggleSave: jest.fn(),
};

jest.mock("@/core/config/feature-flags", () => ({
  FEATURE_FLAGS: { clips: false, feedCatchUp: false },
}));
jest.mock("@/global.css", () => ({}));
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
jest.mock("@/shared/components/social/avatar", () => ({ Avatar: () => null }));
jest.mock("expo-router", () => ({
  useRouter: () => ({ push: jest.fn() }),
  useFocusEffect: (effect: () => void | (() => void)) => {
    const { useEffect } = jest.requireActual("react");
    useEffect(effect, [effect]);
  },
}));
jest.mock("@/core/session/session-provider", () => ({
  useSession: () => ({
    apiClient: {},
    session: { me: { id: "me" }, activeCommunityId: "community-1", memberships: [] },
  }),
}));
jest.mock("@/features/feed/services/feed-api", () => ({ createFeedApi: () => ({}) }));
jest.mock("@/features/feed/hooks/use-feed", () => ({ useFeed: () => mockFeed }));
jest.mock("@/features/feed/hooks/use-viewing-all", () => ({ useViewingAll: () => false }));
jest.mock("@/features/feed/hooks/use-happening-now", () => ({ useHappeningNow: () => [] }));
jest.mock("@/features/feed/hooks/use-community-pulse", () => ({
  useCommunityPulse: () => ({ pulse: null, refreshing: false, refresh: jest.fn(), followedIds: new Set() }),
}));
const mockAds = { slots: [] as unknown[], networkSlots: 0, reportImpression: jest.fn(), open: jest.fn() };
jest.mock("@/features/ads/hooks/use-sponsored-slots", () => ({ useSponsoredSlots: () => mockAds }));
jest.mock("@/features/ads/hooks/use-network-ads", () => ({
  useNetworkAds: (slots: number) => ({ ready: slots > 0, personalised: false }),
}));
jest.mock("@/features/ads/components/network-ad-post", () => {
  const { Text: RNText } = jest.requireActual("react-native");
  return { NetworkAdPost: ({ ready }: { ready: boolean }) => <RNText>{ready ? "GOOGLE AD" : "NOT READY"}</RNText> };
});
jest.mock("@/features/feed/components/feed-header", () => ({
  FeedHeader: () => null,
}));
jest.mock("@/features/feed/components/happening-now", () => ({ HappeningNow: () => null }));
jest.mock("@/features/feed/components/feed-controls", () => ({ FeedFilterChips: () => null }));
jest.mock("@/features/feed/components/premium-posting-banner", () => ({
  PremiumPostingBanner: () => null,
}));
jest.mock("@/features/feed/components/post-item", () => {
  const { Text: RNText } = jest.requireActual("react-native");
  return { PostItem: ({ item }: { item: { body: string } }) => <RNText>{item.body}</RNText> };
});

beforeEach(() => {
  jest.clearAllMocks();
  mockFeed.items = Array.from({ length: 6 }, (_, i) => post(`p${i}`, 50 - i));
  mockFeed.postType = null;
  mockAds.networkSlots = 0;
});

const mount = () =>
  render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 0, left: 0, right: 0, bottom: 0 },
      }}
    >
      <HomeFeedScreen />
    </SafeAreaProvider>,
  );

type Node = { children?: (Node | string)[] | null } | string | null;
function textOrder(): string[] {
  const out: string[] = [];
  const walk = (n: Node | Node[]) => {
    if (n == null) return;
    if (Array.isArray(n)) return n.forEach(walk);
    if (typeof n === "string") return void out.push(n);
    n.children?.forEach(walk);
  };
  walk(screen.toJSON() as Node);
  return out;
}

describe("Home feed Google ads", () => {
  it("shows a Google ad where the server left a slot for one", async () => {
    mockAds.networkSlots = 1;
    await mount();
    await waitFor(() => expect(screen.getByText("GOOGLE AD")).toBeTruthy());
    const order = textOrder();
    expect(order.indexOf("GOOGLE AD")).toBeGreaterThan(order.indexOf("body p2"));
    expect(order.indexOf("GOOGLE AD")).toBeLessThan(order.indexOf("body p3"));
  });

  it("shows none without a slot or in a filtered view", async () => {
    await mount();
    await waitFor(() => expect(screen.getByText("body p0")).toBeTruthy());
    expect(screen.queryByText("GOOGLE AD")).toBeNull();

    await screen.unmount();
    mockAds.networkSlots = 2;
    mockFeed.postType = "POLL" as never;
    await mount();
    await waitFor(() => expect(screen.getByText("body p0")).toBeTruthy());
    expect(screen.queryByText("GOOGLE AD")).toBeNull();
  });
});
