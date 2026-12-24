/** Discover tab: feature tiles first, a few same-origin suggestions, everything else by search. */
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
        { id: "c4", name: "Ethiopians in Canada", description: null, originCountryId: "et", destinationCountryId: "ca" },
        { id: "c5", name: "Ethiopians in USA", description: null, originCountryId: "et", destinationCountryId: "us" },
        { id: "c6", name: "Ethiopians in Germany", description: null, originCountryId: "et", destinationCountryId: "de" },
        { id: "c7", name: "Somalis in UK", description: null, originCountryId: "so", destinationCountryId: "gb" },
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
  it("suggests only same-origin communities, a few of them, with size and route", async () => {
    mockModules = {};
    await mount();
    expect(await screen.findByText("Habesha in London")).toBeTruthy();
    expect(await screen.findByText(/8\.2K members · Ethiopia → United Kingdom/i)).toBeTruthy();
    // Capped at three; other origins (Eritrea, Somalia) are never suggested, even sharing my country.
    expect(screen.getByText("Ethiopians in Canada")).toBeTruthy();
    expect(screen.getByText("Ethiopians in USA")).toBeTruthy();
    expect(screen.queryByText("Ethiopians in Germany")).toBeNull();
    expect(screen.queryByText("Eritreans in Germany")).toBeNull();
    expect(screen.queryByText("Somalis in UK")).toBeNull();
    // Communities I already belong to are listed under "Your communities", once,
    // and not suggested. The home community carries a label.
    expect(screen.getByText("Your communities")).toBeTruthy();
    expect(screen.getAllByText("Ethiopians in the UK")).toHaveLength(1);
    expect(screen.getByText("Home")).toBeTruthy();
    // The header names the community being viewed.
    expect(screen.getByText("Everything happening in Ethiopians in the UK")).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("Open Habesha in London"));
    expect(mockPush).toHaveBeenCalledWith("/(app)/community/c2");
  });

  it("finds communities that are not suggested by searching, and joins from the results", async () => {
    mockModules = {};
    await mount();
    await screen.findByText("Habesha in London");
    await fireEvent.changeText(screen.getByLabelText("Search communities"), "eritrea");
    expect(screen.getByText("Eritreans in Germany")).toBeTruthy();
    expect(screen.queryByText("Habesha in London")).toBeNull();
    // The feature tiles and suggestions give way to the results.
    expect(screen.queryByLabelText("Events")).toBeNull();
    expect(screen.getByText("1 community")).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("Join"));
    expect(mockJoin).toHaveBeenCalledWith("c3");
    expect(await screen.findByText("You joined Eritreans in Germany")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("View its feed"));
    expect(mockView).toHaveBeenCalledWith("c3");
    expect(mockNavigate).toHaveBeenCalledWith("/(app)/(tabs)");
  });

  it("searches communities I already joined and says so; shows an empty state", async () => {
    mockModules = {};
    await mount();
    await screen.findByText("Habesha in London");
    await fireEvent.changeText(screen.getByLabelText("Search communities"), "the uk");
    expect(screen.getByText("Ethiopians in the UK")).toBeTruthy();
    expect(screen.getByText("Joined")).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText("Search communities"), "zzzz");
    expect(screen.getByText("No communities found")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Clear search"));
    expect(screen.getByLabelText("Events")).toBeTruthy();
  });

  it("navigates to enabled explore entries and disables gated ones", async () => {
    mockModules = { EVENTS: true, SHOP_MARKETPLACE: false, MATCHMAKING: true, BUSINESS_DIRECTORY: false, PEOPLE: true, REELS: true };
    await mount();
    await fireEvent.press(await screen.findByLabelText("Events"));
    expect(mockPush).toHaveBeenCalledWith("/(app)/events");
    await fireEvent.press(screen.getByLabelText("Shop"));
    await fireEvent.press(screen.getByLabelText("Business Directory"));
    expect(mockPush).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText("Shop").props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByLabelText("Business Directory").props.accessibilityState).toMatchObject({ disabled: true });
  });

  it("offers only the app's own features as tiles", async () => {
    mockModules = {};
    await mount();
    await screen.findByText("Habesha in London");
    for (const label of ["Events", "Shop", "Dating", "Business Directory", "People"]) {
      expect(screen.getByLabelText(label)).toBeTruthy();
    }
    // Housing, jobs and services live in the feed, not here.
    for (const label of ["Housing", "Jobs", "Services"]) expect(screen.queryByLabelText(label)).toBeNull();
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
