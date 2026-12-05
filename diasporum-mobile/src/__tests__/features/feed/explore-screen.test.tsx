/**
 * ExploreScreen: People use one batched relationships request and the shared
 * row (profile, Follow back), posts like optimistically with rollback, join →
 * switch for communities, search empty state, and the all-failed error state.
 */

import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import ExploreScreen from "@/features/feed/screens/explore-screen";
import { ApiError } from "@/core/api/api-error";

const mockClient = { get: jest.fn(), post: jest.fn(), put: jest.fn(), delete: jest.fn() };
const mockPush = jest.fn();
const mockJoin = jest.fn();
const mockSwitch = jest.fn();
let mockMemberships: { communityId: string }[] = [];

jest.setTimeout(20000);

jest.mock("@/global.css", () => ({}));
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
jest.mock("expo-status-bar", () => ({ StatusBar: () => null }));
jest.mock("expo-router", () => ({
  router: { push: (...a: unknown[]) => mockPush(...a), back: jest.fn() },
  useRouter: () => ({ push: mockPush, back: jest.fn() }),
}));
jest.mock("@/core/navigation/nav-drawer-button", () => ({
  NavLeading: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock("@/features/feed/components/media-image", () => ({ MediaImage: () => null }));
jest.mock("@/features/feed/components/post-item", () => {
  const { Pressable: P, Text: T } = jest.requireActual("react-native");
  return {
    PostItem: ({ item, onReact }: { item: { sourceId: string; body: string; reactionCount: number; viewerReaction: string | null }; onReact: (r: string) => void }) => (
      <P accessibilityLabel={`like ${item.sourceId}`} onPress={() => onReact("LIKE")}>
        <T>{`${item.body} ${item.reactionCount} ${item.viewerReaction ?? "none"}`}</T>
      </P>
    ),
  };
});
jest.mock("@/core/session/session-provider", () => ({
  useSession: () => ({
    apiClient: mockClient,
    session: { me: { id: "me" }, memberships: mockMemberships, activeCommunityId: "k1" },
    joinCommunity: mockJoin,
    setActiveCommunity: mockSwitch,
  }),
}));

const person = (id: string, name: string) => ({
  id,
  username: name.toLowerCase(),
  displayName: name,
  accountStatus: "ACTIVE",
  profileCompleted: true,
  avatarMediaId: null,
});
const rel = (over: Record<string, boolean> = {}) => ({
  following: false,
  followedBy: false,
  mutual: false,
  friends: false,
  blockedByMe: false,
  ...over,
});
const post = {
  itemId: "FEED_POST:p1",
  sourceId: "p1",
  contentType: "GENERAL",
  body: "Coffee meetup",
  title: null,
  mediaIds: [],
  tags: [],
  reactionCount: 2,
  viewerReaction: null,
  saved: false,
};

function routeGets() {
  mockClient.get.mockImplementation((path: string) => {
    if (path.startsWith("/api/v1/communities/k1/members"))
      return Promise.resolve({ items: [person("a", "Abebe"), person("b", "Bethel"), person("me", "Me")] });
    if (path === "/api/v1/me/communities/available")
      return Promise.resolve({ items: [{ id: "k2", name: "Habesha in Manchester", description: "Hi" }] });
    if (path === "/api/v1/me/communities/k1") return Promise.resolve({ id: "k1", name: "Ethiopians in Leeds" });
    if (path.startsWith("/api/v1/feed/community")) return Promise.resolve({ items: [post], nextCursor: null });
    if (path.startsWith("/api/v1/feed/reels/community")) return Promise.resolve({ items: [], nextCursor: null });
    if (path.startsWith("/api/v1/social/relationships?ids="))
      return Promise.resolve({ items: { a: rel({ followedBy: true }), b: rel({ following: true }) } });
    return Promise.reject(new Error("unexpected " + path));
  });
}

async function mount() {
  return render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 0, left: 0, right: 0, bottom: 0 },
      }}
    >
      <ExploreScreen />
    </SafeAreaProvider>,
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  mockMemberships = [];
  routeGets();
});

describe("ExploreScreen", () => {
  it("hides reels while the clips feature is disabled", async () => {
    await mount();
    expect(await screen.findByText("Abebe")).toBeTruthy();
    expect(screen.queryByRole("tab", { name: "Reels" })).toBeNull();
    expect(
      mockClient.get.mock.calls.some(([path]) =>
        String(path).startsWith("/api/v1/feed/reels/community"),
      ),
    ).toBe(false);
  });

  it("loads people with one batched relationship request and follows back", async () => {
    mockClient.post.mockResolvedValue({ following: true });
    await mount();
    expect(await screen.findByText("Abebe")).toBeTruthy();
    expect(screen.getByText("Ethiopians in Leeds")).toBeTruthy();
    expect(screen.queryByText("Me")).toBeNull();
    await waitFor(() => expect(screen.getByLabelText("Follow back Abebe")).toBeTruthy());
    const relCalls = mockClient.get.mock.calls.map((c) => String(c[0])).filter((p) => p.includes("/social/relationship"));
    expect(relCalls).toEqual([expect.stringMatching(/^\/api\/v1\/social\/relationships\?ids=/)]);

    await fireEvent.press(screen.getByLabelText("Follow back Abebe"));
    expect(mockClient.post).toHaveBeenCalledWith("/api/v1/social/follows/a", {}, { authenticated: true });
    await fireEvent.press(screen.getByLabelText("Open Bethel's profile"));
    expect(mockPush).toHaveBeenCalledWith("/(app)/people/b");
  });

  it("likes a post optimistically and rolls back when the request fails", async () => {
    let fail: (e: unknown) => void = () => {};
    mockClient.put.mockReturnValue(new Promise((_, reject) => (fail = reject)));
    await mount();
    await screen.findByText("Abebe");
    await fireEvent.press(screen.getByRole("tab", { name: "Posts" }));
    expect(screen.getByText("Coffee meetup 2 none")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("like p1"));
    expect(screen.getByText("Coffee meetup 3 LIKE")).toBeTruthy(); // optimistic
    expect(mockClient.put).toHaveBeenCalledWith("/api/v1/feed/posts/p1/reaction", { reaction: "LIKE" }, expect.anything());
    fail(new ApiError({ code: "SERVER_ERROR", httpStatus: 500 }));
    await waitFor(() => expect(screen.getByText("Coffee meetup 2 none")).toBeTruthy());
  });

  it("keeps a like when the request succeeds", async () => {
    mockClient.put.mockResolvedValue({});
    await mount();
    await screen.findByText("Abebe");
    await fireEvent.press(screen.getByRole("tab", { name: "Posts" }));
    await fireEvent.press(screen.getByLabelText("like p1"));
    expect(await screen.findByText("Coffee meetup 3 LIKE")).toBeTruthy();
  });

  it("joins a community and then offers to switch to it", async () => {
    mockJoin.mockResolvedValue(undefined);
    mockSwitch.mockResolvedValue(undefined);
    await mount();
    await screen.findByText("Abebe");
    await fireEvent.press(screen.getByRole("tab", { name: "Communities" }));
    await fireEvent.press(screen.getByLabelText("Join Habesha in Manchester"));
    expect(mockJoin).toHaveBeenCalledWith("k2");
    await fireEvent.press(await screen.findByLabelText("Switch to Habesha in Manchester"));
    expect(mockSwitch).toHaveBeenCalledWith("k2");
  });

  it("does not suggest a community that is already joined", async () => {
    mockMemberships = [{ communityId: "k2" }];
    await mount();
    await fireEvent.press(await screen.findByRole("tab", { name: "Communities" }));
    expect(screen.queryByText("Habesha in Manchester")).toBeNull();
    expect(screen.getByText("No communities to join")).toBeTruthy();
  });

  it("shows a search empty state that clears", async () => {
    await mount();
    await screen.findByText("Abebe");
    await fireEvent.changeText(screen.getByLabelText("Search Explore"), "zzz");
    expect(screen.getByText('No people match "zzz"')).toBeTruthy();
    await fireEvent.press(screen.getByText("Clear search"));
    expect(screen.getByText("Abebe")).toBeTruthy();
  });

  it("shows an error with retry when nothing loads", async () => {
    mockClient.get.mockRejectedValue(new ApiError({ code: "NETWORK_ERROR" }));
    await mount();
    expect(await screen.findByText("Couldn't load Explore")).toBeTruthy();
    routeGets();
    await fireEvent.press(screen.getByText("Try again"));
    expect(await screen.findByText("Abebe")).toBeTruthy();
  });
});
