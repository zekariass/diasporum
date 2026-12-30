/** Community page: header facts, members-only tabs, and the Premium posting line. */
import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import CommunityScreen from "@/features/communities/screens/community-screen";

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), navigate: jest.fn(), canGoBack: jest.fn(() => true) };
const mockJoin = jest.fn(async () => undefined);
let mockMemberships: { communityId: string }[] = [];
let mockSubscription: { status: string } | null = null;

const hana = { id: "u9", username: "hana", displayName: "Hana G", avatarMediaId: null };
const onlyHana = () => Promise.resolve({ items: [hana], total: 1 });
let mockMembers: (url: string) => Promise<unknown> = onlyHana;

const mockClient = {
  get: jest.fn((url: string) => {
    if (url.startsWith("/api/v1/communities/overview")) {
      return Promise.resolve({
        items: [{
          communityId: "c2", name: "Eritreans in Germany", description: "A home for the community.",
          origin: { id: "er", name: "Eritrea", iso2: "ER", flagEmoji: null },
          destination: { id: "de", name: "Germany", iso2: "DE", flagEmoji: null },
          memberCount: 12900, joined: mockMemberships.length > 0, followedCount: mockMemberships.length > 0 ? 5 : 0,
          followedPreview: mockMemberships.length > 0 ? [{ userId: "u9", username: "hana", displayName: "Hana G", avatarMediaId: null }] : [],
        }],
      });
    }
    if (url.includes("/members")) return mockMembers(url);
    return Promise.resolve({ items: [], nextCursor: null });
  }),
  post: jest.fn(),
  put: jest.fn(),
  delete: jest.fn(),
};

jest.mock("@/global.css", () => ({}));
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
jest.mock("expo-status-bar", () => ({ StatusBar: () => null }));
jest.mock("expo-router", () => ({
  useRouter: () => mockRouter,
  useLocalSearchParams: () => ({ id: "c2" }),
  get router() {
    return mockRouter;
  },
}));
jest.mock("@/core/session/session-provider", () => ({
  useSession: () => ({
    apiClient: mockClient,
    joinCommunity: mockJoin,
    setActiveCommunity: jest.fn(),
    refresh: jest.fn(),
    session: {
      me: { id: "me" },
      activeCommunityId: "c1",
      profile: { displayName: "Zack", avatarMediaId: null },
      memberships: mockMemberships,
      access: { defaultCommunityId: "c1", activeCommunityId: "c1", communities: [] },
    },
  }),
}));
jest.mock("@/features/billing/hooks/use-billing-api", () => {
  const api = { subscription: () => Promise.resolve(mockSubscription) };
  return { useBillingApi: () => api };
});
jest.mock("@/features/feed/components/post-item", () => ({ PostItem: () => null }));
jest.mock("@/core/navigation/app-tab-bar", () => ({ AppTabBar: () => null }));

function mount() {
  return render(
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
      <CommunityScreen />
    </SafeAreaProvider>,
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  mockMemberships = [];
  mockSubscription = null;
  mockMembers = onlyHana;
});

describe("Community page", () => {
  it("offers Join to a visitor and keeps members-only content closed", async () => {
    await mount();
    expect(await screen.findByText("12.9K members · Eritrea → Germany", { exact: false })).toBeTruthy();
    expect(screen.getByText("Join this community to see its posts, events and members.")).toBeTruthy();
    expect(screen.queryByTestId("followed-facepile")).toBeNull();
    expect(mockClient.get).not.toHaveBeenCalledWith(expect.stringContaining("/feed/community"), expect.anything());

    await fireEvent.press(screen.getByLabelText("Join"));
    expect(mockJoin).toHaveBeenCalledWith("c2");
  });

  it("shows followed members, the Premium posting line and the member list to a member", async () => {
    mockMemberships = [{ communityId: "c2" }];
    await mount();
    expect(await screen.findByText("Hana and 4 others you follow")).toBeTruthy();
    expect(await screen.findByText("Replying is free · posting needs Premium")).toBeTruthy();
    expect(screen.getByLabelText("Joined")).toBeTruthy();

    await fireEvent.press(screen.getByRole("tab", { name: "Members" }));
    await waitFor(() => expect(screen.getByLabelText("Hana G")).toBeTruthy());
  });

  const members = (from: number, count: number) =>
    Array.from({ length: count }, (_, i) => ({
      id: `m${from + i}`, username: `m${from + i}`, displayName: `Member ${from + i}`, avatarMediaId: null,
    }));
  const memberCalls = () => mockClient.get.mock.calls.map(([url]) => url).filter((url) => url.includes("/members"));
  const reachEnd = () => fireEvent(screen.getByTestId("community-list"), "endReached");

  it("loads more members at the end of the list, and stops after the last page", async () => {
    mockMemberships = [{ communityId: "c2" }];
    // Page 0 is one short: the server hides a blocked member but still counts them.
    mockMembers = (url) =>
      Promise.resolve({ items: url.includes("page=0") ? members(0, 29) : members(30, 2), total: 32 });
    await mount();
    expect(memberCalls()).toHaveLength(0); // not before the tab is opened
    await fireEvent.press(screen.getByRole("tab", { name: "Members" }));
    expect(await screen.findByLabelText("Member 0")).toBeTruthy();
    await reachEnd();
    await waitFor(() => expect(memberCalls()).toHaveLength(2));
    expect(memberCalls()).toEqual([
      "/api/v1/communities/c2/members?page=0&s=30",
      "/api/v1/communities/c2/members?page=1&s=30",
    ]);
    await waitFor(() => expect(screen.getByTestId("community-list").props.data).toHaveLength(31));

    await reachEnd();
    await fireEvent.press(screen.getByRole("tab", { name: "About" }));
    await fireEvent.press(screen.getByRole("tab", { name: "Members" }));
    expect(memberCalls()).toHaveLength(2);
    expect(screen.getByLabelText("Member 0")).toBeTruthy();
  });

  it("offers to try again when members can't be loaded", async () => {
    mockMemberships = [{ communityId: "c2" }];
    mockMembers = () => Promise.reject(new Error("offline"));
    await mount();
    await fireEvent.press(screen.getByRole("tab", { name: "Members" }));
    expect(await screen.findByText("Couldn't load members.")).toBeTruthy();
    mockMembers = onlyHana;
    await fireEvent.press(screen.getByText("Try again"));
    expect(await screen.findByLabelText("Hana G")).toBeTruthy();
    expect(screen.queryByText("Try again")).toBeNull();
  });
});
