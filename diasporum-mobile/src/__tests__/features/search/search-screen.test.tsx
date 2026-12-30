/**
 * SearchScreen: nothing is asked before two letters, results are grouped, the
 * chips open a full list that loads more, likes roll back, closed member lists
 * are not asked for, and one failing group does not hide the others.
 */

import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { ApiError } from "@/core/api/api-error";
import SearchScreen from "@/features/search/screens/search-screen";

const mockClient = { get: jest.fn(), post: jest.fn(), put: jest.fn(), delete: jest.fn() };
const mockPush = jest.fn();
let mockSharesCountry = true;

jest.setTimeout(20000);

jest.mock("@/global.css", () => ({}));
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
jest.mock("expo-status-bar", () => ({ StatusBar: () => null }));
jest.mock("expo-router", () => ({
  router: { push: jest.fn(), back: jest.fn() },
  useRouter: () => ({ push: mockPush, back: jest.fn() }),
}));
jest.mock("@/shared/components/social/avatar", () => ({ Avatar: () => null }));
jest.mock("@/features/communities/components/community-avatar", () => ({ CommunityAvatar: () => null }));
jest.mock("@/features/feed/hooks/use-active-community-name", () => ({
  useActiveCommunityName: () => "Ethiopians in Leeds",
}));
jest.mock("@/features/feed/components/post-item", () => {
  const { Pressable: P, Text: T } = jest.requireActual("react-native");
  return {
    PostItem: ({ item, onReact }: { item: { sourceId: string; body: string; reactionCount: number }; onReact: (r: string) => void }) => (
      <P accessibilityLabel={`like ${item.sourceId}`} onPress={() => onReact("LIKE")}>
        <T>{`${item.body} ${item.reactionCount}`}</T>
      </P>
    ),
  };
});
jest.mock("@/core/session/session-provider", () => ({
  useSession: () => ({
    apiClient: mockClient,
    session: {
      me: { id: "me" },
      memberships: [{ communityId: "k1" }, { communityId: "k2" }],
      activeCommunityId: "k1",
      access: { communities: [{ communityId: "k1", sharesCountry: mockSharesCountry }] },
    },
  }),
}));

const person = (n: number) => ({
  id: `u${n}`,
  username: `visa${n}`,
  displayName: `Visa Person ${n}`,
  avatarMediaId: null,
  bio: null,
});
const post = (n: number) => ({
  itemId: `FEED_POST:p${n}`,
  sourceId: `p${n}`,
  contentType: "GENERAL",
  body: `Visa post ${n}`,
  title: null,
  reactionCount: 2,
  viewerReaction: null,
  saved: false,
});
const community = (id: string, name: string) => ({ id, name, description: null });

type Reply = unknown | (() => Promise<unknown>);
function replies(over: Partial<Record<"people" | "posts" | "communities", Reply>> = {}) {
  const answer = (r: Reply) => (typeof r === "function" ? (r as () => Promise<unknown>)() : Promise.resolve(r));
  mockClient.get.mockImplementation((path: string) => {
    if (path.startsWith("/api/v1/communities/k1/members"))
      return answer(over.people ?? { items: [person(1), person(2), person(3), person(4)], total: 24 });
    if (path.startsWith("/api/v1/feed/search"))
      return answer(over.posts ?? { items: [post(1), post(2)], nextCursor: null });
    if (path.startsWith("/api/v1/taxonomy/communities?"))
      return answer(over.communities ?? { items: [community("k2", "Visa Helpers")], total: 1 });
    if (path.startsWith("/api/v1/social/relationships")) return Promise.resolve({ items: {} });
    return Promise.reject(new Error("unexpected " + path));
  });
}
const asked = (part: string) => mockClient.get.mock.calls.map(([p]) => String(p)).filter((p) => p.includes(part));

async function mount(text?: string) {
  await render(
    <SafeAreaProvider
      initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}
    >
      <SearchScreen />
    </SafeAreaProvider>,
  );
  if (text) await type(text);
}
const type = (text: string) => fireEvent.changeText(screen.getByLabelText("Search"), text);

beforeEach(() => {
  jest.clearAllMocks();
  mockSharesCountry = true;
  replies();
});

describe("SearchScreen", () => {
  it("opens with the keyboard ready and waits for two letters", async () => {
    await mount();
    expect(screen.getByLabelText("Search").props.autoFocus).toBe(true);
    expect(screen.getByText("Search Ethiopians in Leeds")).toBeTruthy();
    await type("v");
    await new Promise((r) => setTimeout(r, 400));
    expect(mockClient.get).not.toHaveBeenCalled();
    expect(screen.getByText("Search Ethiopians in Leeds")).toBeTruthy();
  });

  it("searches once typing pauses and groups the first few of each", async () => {
    await mount("vi");
    await type(" visa & work ");
    expect(await screen.findByText("Visa Person 1")).toBeTruthy();
    expect(asked("/feed/search")).toEqual([
      "/api/v1/feed/search?communityId=k1&q=visa%20%26%20work&size=20",
    ]);
    expect(asked("/members")).toEqual(["/api/v1/communities/k1/members?page=0&s=20&q=visa%20%26%20work"]);
    expect(screen.getByText("Visa Person 3")).toBeTruthy();
    expect(screen.queryByText("Visa Person 4")).toBeNull();
    expect(screen.getByText("Visa post 2 2")).toBeTruthy();
    expect(screen.getByText("Joined")).toBeTruthy();
    expect(screen.queryByLabelText("See all Posts")).toBeNull(); // both are already shown

    await fireEvent.press(screen.getByLabelText("Open Visa Person 1's profile"));
    expect(mockPush).toHaveBeenCalledWith("/(app)/people/u1");
    await fireEvent.press(screen.getByLabelText("Open Visa Helpers"));
    expect(mockPush).toHaveBeenCalledWith("/(app)/community/k2");
  });

  it("lists everyone found under People and loads the next page", async () => {
    await mount("visa");
    await fireEvent.press(await screen.findByLabelText("See all People"));
    expect(screen.getByRole("tab", { name: "People · 24" })).toBeSelected();
    expect(screen.getByText("Visa Person 4")).toBeTruthy();
    expect(screen.queryByText("Visa post 1 2")).toBeNull();

    replies({ people: { items: [person(4), person(5)], total: 24 } });
    const list = screen.getByTestId("search-results");
    await fireEvent(list, "endReached");
    expect(await screen.findByText("Visa Person 5")).toBeTruthy();
    expect(screen.getAllByText("Visa Person 4")).toHaveLength(1);
    expect(asked("/members?page=1")).toHaveLength(1);
  });

  it("ignores an answer that arrives after the text changed", async () => {
    let late: (v: unknown) => void = () => {};
    replies({ posts: () => new Promise((resolve) => (late = resolve)) });
    await mount("visa");
    await waitFor(() => expect(asked("/feed/search")).toHaveLength(1));
    replies({ posts: { items: [post(9)], nextCursor: null } });
    await type("coffee");
    expect(await screen.findByText("Visa post 9 2")).toBeTruthy();
    late({ items: [post(1)], nextCursor: null });
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByText("Visa post 1 2")).toBeNull();
  });

  it("takes a like back when it fails", async () => {
    let fail: (e: unknown) => void = () => {};
    mockClient.put.mockReturnValue(new Promise((_, reject) => (fail = reject)));
    await mount("visa");
    await fireEvent.press(await screen.findByLabelText("like p1"));
    expect(screen.getByText("Visa post 1 3")).toBeTruthy();
    fail(new ApiError({ code: "SERVER_ERROR", httpStatus: 500 }));
    expect(await screen.findByText("Visa post 1 2")).toBeTruthy();
  });

  it("does not ask for members where the member list is closed", async () => {
    mockSharesCountry = false;
    await mount("visa");
    expect(await screen.findByText("Visa post 1 2")).toBeTruthy();
    expect(asked("/members")).toHaveLength(0);
    await fireEvent.press(screen.getByRole("tab", { name: "People" }));
    expect(screen.getByText("Member list closed here")).toBeTruthy();
  });

  it("says when nothing is found", async () => {
    replies({
      people: { items: [], total: 0 },
      posts: { items: [], nextCursor: null },
      communities: { items: [], total: 0 },
    });
    await mount("zzz");
    expect(await screen.findByText('Nothing found for "zzz"')).toBeTruthy();
    await fireEvent.press(screen.getByRole("tab", { name: "Posts" }));
    expect(screen.getByText('No posts match "zzz"')).toBeTruthy();
  });

  it("keeps the other groups when one fails, and retries it", async () => {
    const down = () => Promise.reject(new ApiError({ code: "NETWORK_ERROR" }));
    replies({ posts: down });
    await mount("visa");
    expect(await screen.findByText("Visa Person 1")).toBeTruthy();
    expect(screen.getByText("Couldn't search posts")).toBeTruthy();
    replies();
    await fireEvent.press(screen.getByText("Try again"));
    expect(await screen.findByText("Visa post 1 2")).toBeTruthy();
  });

  it("shows one error when everything fails", async () => {
    const down = () => Promise.reject(new ApiError({ code: "NETWORK_ERROR" }));
    replies({ people: down, posts: down, communities: down });
    await mount("visa");
    expect(await screen.findByText("Couldn't search")).toBeTruthy();
    replies();
    await fireEvent.press(screen.getByText("Try again"));
    expect(await screen.findByText("Visa Person 1")).toBeTruthy();
  });
});
