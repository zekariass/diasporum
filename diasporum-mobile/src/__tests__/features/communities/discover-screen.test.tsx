/** Discover tab: explore entries are gated by community module, tab set is the Figma one. */
import React from "react";
import { fireEvent, render, screen } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import DiscoverScreen from "@/features/communities/screens/discover-screen";
import { EXPLORE_ENTRIES } from "@/features/communities/utils/explore-entries";

const mockPush = jest.fn();
let mockModules: Record<string, boolean> = {};

jest.mock("@/global.css", () => ({}));
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
jest.mock("expo-status-bar", () => ({ StatusBar: () => null }));
jest.mock("expo-router", () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock("@/features/communities/services/community-api", () => ({
  createCommunityApi: () => ({
    availableCommunities: async () => ({ items: [{ id: "c2", name: "Habesha in London", description: null }] }),
  }),
}));
jest.mock("@/features/onboarding/services/taxonomy-api", () => ({
  createTaxonomyApi: () => ({
    communities: async () => ({ items: [{ id: "c1", name: "Ethiopians in the UK" }] }),
  }),
}));
jest.mock("@/core/session/session-provider", () => {
  const apiClient = {};
  const joinCommunity = jest.fn();
  const setActiveCommunity = jest.fn();
  const memberships = [{ communityId: "c1", role: "MEMBER" }];
  return {
    useSession: () => ({
      apiClient,
      joinCommunity,
      setActiveCommunity,
      session: {
        activeCommunityId: "c1",
        memberships,
        access: {
          defaultCommunityId: "c1",
          activeCommunityId: "c1",
          communities: [{ communityId: "c1", modules: mockModules }],
        },
      },
    }),
  };
});

function mount() {
  return render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 0, left: 0, right: 0, bottom: 0 },
      }}
    >
      <DiscoverScreen />
    </SafeAreaProvider>,
  );
}

beforeEach(() => mockPush.mockClear());

describe("Discover", () => {
  it("lists joined and joinable communities", async () => {
    mockModules = {};
    await mount();
    expect(await screen.findByText("Ethiopians in the UK")).toBeTruthy();
    expect(screen.getByText("Default")).toBeTruthy();
    expect(screen.getByText("Habesha in London")).toBeTruthy();
    expect(screen.getByLabelText("Join")).toBeTruthy();
  });

  it("navigates to enabled explore entries and disables gated ones", async () => {
    mockModules = { EVENTS: true, SHOP_MARKETPLACE: false, MATCHMAKING: true, BUSINESS_DIRECTORY: false, PEOPLE: true, REELS: true };
    await mount();
    await screen.findByText("Explore");
    await fireEvent.press(screen.getByLabelText("Events"));
    expect(mockPush).toHaveBeenCalledWith("/(app)/events");
    await fireEvent.press(screen.getByLabelText("Shop"));
    await fireEvent.press(screen.getByLabelText("Business Directory"));
    expect(mockPush).toHaveBeenCalledTimes(1);
    expect(screen.getAllByText("Not available in this community")).toHaveLength(2);
  });

  it("covers every destination the feature drawer offers beyond the tabs", () => {
    expect(EXPLORE_ENTRIES.map((e) => e.route)).toEqual([
      "/(app)/events",
      "/(app)/shop",
      "/(app)/matchmaking",
      "/(app)/businesses",
      "/(app)/people",
      "/(app)/reels",
    ]);
  });
});
