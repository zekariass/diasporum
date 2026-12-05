/** Discover tab: explore entries are gated by community module, tab set is the Figma one. */
import React from "react";
import { fireEvent, render, screen } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import DiscoverScreen from "@/features/communities/screens/discover-screen";
import { EXPLORE_ENTRIES } from "@/features/communities/utils/explore-entries";

const mockPush = jest.fn();
const mockJoin = jest.fn(async (_id: string) => undefined);
const mockView = jest.fn(async (_id: string) => undefined);
const mockNavigate = jest.fn();
let mockModules: Record<string, boolean> = {};

jest.mock("@/global.css", () => ({}));
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
jest.mock("expo-status-bar", () => ({ StatusBar: () => null }));
jest.mock("expo-router", () => ({ useRouter: () => ({ push: mockPush, navigate: mockNavigate }) }));
jest.mock("@/features/communities/services/community-api", () => ({
  createCommunityApi: () => ({
    availableCommunities: async () => ({
      items: [
        { id: "c2", name: "Habesha in London", description: "Events and food spots.", originCountryId: "et", destinationCountryId: "gb" },
        { id: "c3", name: "Eritreans in Germany", description: null, originCountryId: "er", destinationCountryId: "de" },
      ],
    }),
    overview: async (ids: string[]) => ({
      items: ids.map((id) => ({
        communityId: id,
        name: id,
        description: null,
        origin: { id: "o", name: "Ethiopia", iso2: "ET", flagEmoji: null },
        destination: { id: "d", name: "United Kingdom", iso2: "GB", flagEmoji: null },
        memberCount: id === "c2" ? 8200 : 1,
        joined: false,
        followedCount: 0,
        followedPreview: [],
      })),
    }),
  }),
}));
jest.mock("@/features/onboarding/services/taxonomy-api", () => ({
  createTaxonomyApi: () => ({
    communities: async () => ({ items: [{ id: "c1", name: "Ethiopians in the UK" }] }),
  }),
}));
jest.mock("@/core/session/session-provider", () => {
  const apiClient = {};
  const joinCommunity = (id: string) => mockJoin(id);
  const setActiveCommunity = (id: string) => mockView(id);
  const memberships = [{ communityId: "c1", role: "MEMBER" }];
  return {
    useSession: () => ({
      apiClient,
      joinCommunity,
      setActiveCommunity,
      session: {
        activeCommunityId: "c1",
        profile: { originCountryId: "et", currentCountryId: "gb" },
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
  it("shows my communities as pills and suggestions as cards with size and route", async () => {
    mockModules = {};
    await mount();
    expect(await screen.findByLabelText("Ethiopians in the UK, viewing")).toBeTruthy();
    expect(await screen.findByText(/8\.2K members · Ethiopia → United Kingdom/i)).toBeTruthy();
    expect(screen.getByText("Events and food spots.")).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("Ethiopians in the UK, viewing"));
    expect(mockPush).toHaveBeenCalledWith("/(app)/community/c1");
  });

  it("filters suggestions by where I live and where I come from, and joins", async () => {
    mockModules = {};
    await mount();
    await screen.findByText("Habesha in London");
    // Shares neither of the viewer's countries: found only by searching.
    expect(screen.queryByText("Eritreans in Germany")).toBeNull();
    await fireEvent.changeText(screen.getByLabelText("Search communities"), "eritrea");
    expect(screen.getByText("Eritreans in Germany")).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText("Search communities"), "");

    await fireEvent.press(screen.getByLabelText("Near you"));
    expect(screen.queryByText("Eritreans in Germany")).toBeNull();
    await fireEvent.press(screen.getByLabelText("By origin"));
    expect(screen.getByText("Habesha in London")).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("Join"));
    expect(mockJoin).toHaveBeenCalledWith("c2");
    // Joining says what posting costs and offers the way to its feed.
    expect(await screen.findByText("You joined Habesha in London")).toBeTruthy();
    expect(screen.getByText("Reading and replying are free. Posting here needs Premium.")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("View its feed"));
    expect(mockView).toHaveBeenCalledWith("c2");
    expect(mockNavigate).toHaveBeenCalledWith("/(app)/(tabs)");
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
