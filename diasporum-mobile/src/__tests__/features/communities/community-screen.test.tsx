/** Community page: header facts, members-only tabs, and the Premium posting line. */
import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import CommunityScreen from "@/features/communities/screens/community-screen";

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), navigate: jest.fn(), canGoBack: jest.fn(() => true) };
const mockJoin = jest.fn(async () => undefined);
let mockMemberships: { communityId: string }[] = [];
let mockSubscription: { status: string } | null = null;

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
    if (url.includes("/members")) {
      return Promise.resolve({ items: [{ id: "u9", username: "hana", displayName: "Hana G", avatarMediaId: null }] });
    }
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
});
