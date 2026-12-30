/**
 * Home with FEATURE_FLAGS.feedCatchUp on: in Latest, the "You're all caught
 * up" divider sits between posts newer than the last visit and older ones, and
 * the "↑ N new posts" pill reloads the feed. For you shows neither.
 */
import React from "react";
import { AppState, type AppStateStatus } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import HomeFeedScreen from "@/features/feed/screens/home-feed-screen";
import type { FeedItem } from "@/features/feed/types/feed-types";
import { writeLastVisit } from "@/features/feed/utils/feed-last-visit";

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
  FEATURE_FLAGS: { clips: false, feedCatchUp: true },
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
jest.mock("@/features/ads/hooks/use-sponsored-slots", () => ({
  useSponsoredSlots: () => ({ slots: [], reportImpression: jest.fn(), open: jest.fn() }),
}));
jest.mock("@/features/feed/components/feed-header", () => ({
  FeedHeader: () => null,
  HomeClocks: () => null,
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

let appListeners: ((s: AppStateStatus) => void)[] = [];

beforeEach(async () => {
  jest.clearAllMocks();
  await AsyncStorage.clear();
  mockFeed.mode = "LATEST";
  mockFeed.items = [post("new", 30), post("old", 10)];
  mockFeed.peekNewer.mockResolvedValue([]);
  appListeners = [];
  Object.defineProperty(AppState, "currentState", { value: "active", configurable: true });
  jest.spyOn(AppState, "addEventListener").mockImplementation((_type, listener) => {
    appListeners.push(listener as (s: AppStateStatus) => void);
    return {
      remove: () => {
        appListeners = appListeners.filter((l) => l !== listener);
      },
    } as ReturnType<typeof AppState.addEventListener>;
  });
});

afterEach(() => jest.restoreAllMocks());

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

/** Text on screen in order, to check where the divider sits. */
type Node = { children?: (Node | string)[] | null } | string | null;
function textOrder(): string {
  const out: string[] = [];
  const walk = (n: Node | Node[]) => {
    if (n == null) return;
    if (Array.isArray(n)) return n.forEach(walk);
    if (typeof n === "string") return void out.push(n);
    n.children?.forEach(walk);
  };
  walk(screen.toJSON() as Node);
  return out.join(" | ");
}

describe("Home feed catch-up", () => {
  it("puts the caught-up divider between new and already-seen posts in Latest", async () => {
    await writeLastVisit("me", "LATEST:community-1", at(20));
    await mount();
    expect(
      await screen.findByText("Everything below was already here on your last visit."),
    ).toBeTruthy();
    const order = textOrder();
    expect(order.indexOf("body new")).toBeLessThan(order.indexOf("You're all caught up"));
    expect(order.indexOf("You're all caught up")).toBeLessThan(order.indexOf("body old"));
    // The end of the list doesn't repeat it.
    expect(screen.getAllByText("You're all caught up")).toHaveLength(1);
    expect(screen.getByText("That's everything for now")).toBeTruthy();
  });

  it("shows no divider on a first visit or in For you", async () => {
    await mount();
    await waitFor(() => expect(screen.getByText("body new")).toBeTruthy());
    expect(screen.queryByText("Everything below was already here on your last visit.")).toBeNull();

    mockFeed.mode = "FOR_YOU";
    await writeLastVisit("me", "FOR_YOU:community-1", at(20));
    await screen.unmount();
    await mount();
    await waitFor(() => expect(screen.getByText("body new")).toBeTruthy());
    expect(screen.queryByText("Everything below was already here on your last visit.")).toBeNull();
  });

  it("offers newer posts on return and reloads the feed from the pill", async () => {
    mockFeed.peekNewer.mockResolvedValue([post("n1", 40), post("n2", 35)]);
    await mount();
    await act(async () => [...appListeners].forEach((l) => l("active")));
    await fireEvent.press(await screen.findByLabelText("2 new posts"));
    expect(mockFeed.refresh).toHaveBeenCalled();
    expect(screen.queryByText("2 new posts")).toBeNull();
  });
});
