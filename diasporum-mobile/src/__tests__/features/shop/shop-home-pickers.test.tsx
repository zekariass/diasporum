/**
 * Shop home: Country and Community pickers (defaults, remembered choice, community filter),
 * the applied-filter chips that replaced the category chip row, and the empty states.
 */
import React from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import * as SecureStore from "expo-secure-store";

import BrowseScreen from "@/features/shop/screens/browse-screen";
import { resetChosenMarketForTests } from "@/features/shop/services/market-preference";
import { resetChosenCommunityForTests } from "@/features/shop/services/community-preference";
import { resetCountryCommunitiesForTests } from "@/features/shop/hooks/use-country-communities";

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), navigate: jest.fn(), canGoBack: jest.fn(() => true) };
const mockClient = { get: jest.fn(), post: jest.fn(), put: jest.fn(), patch: jest.fn(), delete: jest.fn() };
let mockSession: Record<string, unknown> = {};
let mockDrawer: React.ReactElement | null = null;
const mockStore: Record<string, string> = {};

jest.mock("@/global.css", () => ({}));
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
jest.mock("expo-crypto", () => ({ randomUUID: () => "key-1" }));
jest.mock("expo-web-browser", () => ({}));
jest.mock("expo-secure-store", () => ({
  getItemAsync: jest.fn(async (key: string) => mockStore[key] ?? null),
  setItemAsync: jest.fn(async (key: string, value: string) => { mockStore[key] = value; }),
  deleteItemAsync: jest.fn(async (key: string) => { delete mockStore[key]; }),
}));
jest.mock("expo-router", () => {
  const ReactActual = jest.requireActual<typeof import("react")>("react");
  return {
    useRouter: () => mockRouter,
    router: mockRouter,
    useLocalSearchParams: () => ({}),
    usePathname: () => "/shop/browse",
    useFocusEffect: (effect: () => void) => ReactActual.useEffect(effect, [effect]),
  };
});
jest.mock("@/core/session/session-provider", () => ({
  useSession: () => ({ apiClient: mockClient, session: mockSession, isLoading: false }),
}));
jest.mock("@/core/navigation/feature-right-drawer", () => ({
  useFeatureRightDrawer: (node: React.ReactElement) => { mockDrawer = node; },
}));
jest.mock("@/features/shop/services/payment-session", () => ({ openOrderPayment: jest.fn() }));

const gbp = (amountMinor: number) => ({ amountMinor, currencyCode: "GBP", exponent: 2 });
const market = (countryId: string, countryName: string, iso2: string, flagEmoji: string, defaultCurrency: string) =>
  ({ countryId, countryName, iso2, flagEmoji, defaultCurrency, marketStatus: "ACTIVE" });
const US = market("us", "United States", "US", "🇺🇸", "USD");
const GB = market("gb", "United Kingdom", "GB", "🇬🇧", "GBP");
const KE = market("ke", "Kenya", "KE", "🇰🇪", "KES");
const CA = market("ca", "Canada", "CA", "🇨🇦", "CAD");
const CARD = {
  id: "p1", shopId: "s1", shopName: "Tsion Crafts", name: "Habesha kemis", brand: null, condition: "NEW",
  imageMediaId: null, imageUrl: null, price: gbp(8500), compareAtPrice: null, variantSummary: null,
  favouriteCount: 0, favourited: false, available: true, publishedAt: "2026-01-01T00:00:00Z",
};

const ctx = (communityId: string, communityName: string, destinationCountryId = "us") => ({
  communityId, communityName, accessType: "DEFAULT", originCountryId: "et", destinationCountryId, modules: {},
});
const member = (communityId: string) => ({ communityId, status: "ACTIVE" });
const sessionWith = (over: {
  country?: string; home?: string | null; active?: string | null; communities?: [string, string, string?][];
}) => ({
  me: { id: "me" },
  profile: { currentCountryId: over.country ?? "us", displayName: "Sara T." },
  memberships: (over.communities ?? []).map(([id]) => member(id)),
  activeCommunityId: over.active ?? null,
  access: {
    defaultCommunityId: over.home ?? null,
    activeCommunityId: over.active ?? null,
    communities: (over.communities ?? []).map(([id, name, destination]) => ctx(id, name, destination)),
  },
});
const COMMUNITIES: [string, string][] = [["c-other", "Eritreans in US"], ["c-home", "Ethiopians in US"]];

let markets: unknown[] = [US, GB, KE, CA];
/** What the community catalogue returns for a destination country. */
let catalogue: Record<string, { id: string; name: string; originCountryId: string; destinationCountryId: string }[]> = {};
let searchResult: { items: unknown[]; nextCursor: string | null } = { items: [CARD], nextCursor: null };

const searchUrls = () => mockClient.get.mock.calls.map(([url]) => url as string)
  .filter((url) => url.startsWith("/api/v1/shop/products?"));
const lastSearch = () => searchUrls().at(-1) ?? "";

function mount() {
  return render(
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
      <BrowseScreen />
    </SafeAreaProvider>,
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  resetChosenMarketForTests();
  resetChosenCommunityForTests();
  resetCountryCommunitiesForTests();
  for (const key of Object.keys(mockStore)) delete mockStore[key];
  mockDrawer = null;
  markets = [US, GB, KE, CA];
  catalogue = {};
  searchResult = { items: [CARD], nextCursor: null };
  mockSession = sessionWith({ home: "c-home", active: "c-other", communities: COMMUNITIES });
  mockClient.get.mockImplementation((url: string) => {
    if (url === "/api/v1/shop/markets") return Promise.resolve(markets);
    if (url.startsWith("/api/v1/shop/categories")) return Promise.resolve([{ id: "cat-1", name: "Clothing" }]);
    if (url.startsWith("/api/v1/shop/products?")) return Promise.resolve(searchResult);
    if (url.startsWith("/api/v1/shop/me/cart/count")) return Promise.resolve({ count: 0 });
    if (url.startsWith("/api/v1/taxonomy/communities?")) {
      const destination = new URLSearchParams(url.split("?")[1]).get("destinationCountryId") ?? "";
      return Promise.resolve({ items: catalogue[destination] ?? [], total: 0, page: 0, size: 100 });
    }
    return Promise.resolve({ items: [], messages: 0 });
  });
  mockClient.post.mockResolvedValue({});
});

describe("Shop home pickers: defaults", () => {
  it("opens on the residence country and the home community, both visible at once", async () => {
    await mount();
    expect(await screen.findByText("Habesha kemis")).toBeTruthy();

    expect(screen.getByLabelText("Shopping in the United States. Change country")).toBeTruthy();
    expect(screen.getByText("Country")).toBeTruthy();
    expect(screen.getByText("USD")).toBeTruthy();
    expect(screen.getByText("United States")).toBeTruthy();
    expect(screen.getByLabelText("Community: Ethiopians in US. Change community")).toBeTruthy();
    expect(screen.getByText("For sale in the United States")).toBeTruthy();
    expect(screen.getByText("From shops linked to Ethiopians in US")).toBeTruthy();
    expect(lastSearch()).toContain("marketCountryId=us");
    expect(lastSearch()).toContain("communityId=c-home");
  });

  it("falls back to the active community when there is no home community", async () => {
    mockSession = sessionWith({ home: null, active: "c-other", communities: COMMUNITIES });
    await mount();
    await screen.findByText("Habesha kemis");
    expect(screen.getByLabelText("Community: Eritreans in US. Change community")).toBeTruthy();
    expect(lastSearch()).toContain("communityId=c-other");
  });

  it("falls back to all communities when the user has none", async () => {
    mockSession = sessionWith({ home: null, active: null, communities: [] });
    await mount();
    await screen.findByText("Habesha kemis");
    expect(screen.getByLabelText("Community: all communities. Change community")).toBeTruthy();
    expect(screen.getByText("All communities")).toBeTruthy();
    expect(lastSearch()).not.toContain("communityId");
  });

  it("falls back to the first open market when the residence country has no market", async () => {
    mockSession = sessionWith({ country: "de", home: "c-home", communities: COMMUNITIES });
    await mount();
    await screen.findByText("Habesha kemis");
    expect(screen.getByLabelText("Shopping in the United States. Change country")).toBeTruthy();
  });

  it("uses the residence country when it is not the first market", async () => {
    mockSession = sessionWith({ country: "ke", home: "c-home", communities: COMMUNITIES });
    await mount();
    await screen.findByText("Habesha kemis");
    expect(screen.getByLabelText("Shopping in Kenya. Change country")).toBeTruthy();
    expect(screen.getByText("For sale in Kenya")).toBeTruthy();
    // The buyer's communities live in the US, so in Kenya the community card starts on all.
    expect(screen.getByLabelText("Community: all communities. Change community")).toBeTruthy();
    expect(lastSearch()).not.toContain("communityId");
  });
});

describe("Shop home pickers: community choice", () => {
  it("lists all communities, then the home community first and marked", async () => {
    await mount();
    await screen.findByText("Habesha kemis");
    await fireEvent.press(screen.getByLabelText("Community: Ethiopians in US. Change community"));

    const rows = screen.getAllByRole("radio").map((row) => row.props.accessibilityLabel);
    expect(rows).toEqual(["All communities", "Ethiopians in US", "Eritreans in US"]);
    expect(screen.getByText("Your home community")).toBeTruthy();
  });

  it("sends the chosen community, omits it for all, and remembers the choice on the device", async () => {
    await mount();
    await screen.findByText("Habesha kemis");

    await fireEvent.press(screen.getByLabelText("Community: Ethiopians in US. Change community"));
    await fireEvent.press(screen.getByLabelText("Eritreans in US"));
    await waitFor(() => expect(lastSearch()).toContain("communityId=c-other"));
    expect(SecureStore.setItemAsync).toHaveBeenCalledWith("dsp_shop_community_us", "c-other");
    expect(screen.getByText("From shops linked to Eritreans in US")).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("Community: Eritreans in US. Change community"));
    await fireEvent.press(screen.getByLabelText("All communities"));
    await waitFor(() => expect(lastSearch()).not.toContain("communityId"));
    expect(SecureStore.setItemAsync).toHaveBeenCalledWith("dsp_shop_community_us", "__all__");
    expect(screen.queryByText(/From shops linked to/)).toBeNull();
  });

  it("starts on a remembered choice, including an explicit 'All communities'", async () => {
    mockStore.dsp_shop_community_us = "__all__";
    await mount();
    await screen.findByText("Habesha kemis");
    await waitFor(() => expect(screen.getByLabelText("Community: all communities. Change community")).toBeTruthy());
    await waitFor(() => expect(lastSearch()).not.toContain("communityId"));
  });

  it("ignores a remembered community the user no longer belongs to", async () => {
    mockStore.dsp_shop_community_us = "c-gone";
    await mount();
    await screen.findByText("Habesha kemis");
    expect(screen.getByLabelText("Community: Ethiopians in US. Change community")).toBeTruthy();
    expect(lastSearch()).toContain("communityId=c-home");
  });

  it("switches the country from its sheet", async () => {
    await mount();
    await screen.findByText("Habesha kemis");
    await fireEvent.press(screen.getByLabelText("Shopping in the United States. Change country"));
    expect(screen.getByText("KES")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("🇰🇪 Kenya"));
    await waitFor(() => expect(lastSearch()).toContain("marketCountryId=ke"));
    expect(screen.getByText("For sale in Kenya")).toBeTruthy();
  });
});

describe("Shop home pickers: the community follows the country", () => {
  const eth = (id: string, name: string, destinationCountryId: string, originCountryId = "et") =>
    ({ id, name, originCountryId, destinationCountryId });
  const switchCountry = async (from: string, to: string) => {
    await fireEvent.press(screen.getByLabelText(`Shopping in ${from}. Change country`));
    await fireEvent.press(screen.getByLabelText(to));
  };

  it("moves to the community the buyer belongs to in the new country", async () => {
    mockSession = sessionWith({
      home: "c-home", active: "c-home",
      communities: [["c-home", "Ethiopians in US"], ["c-gb", "Ethiopians in UK", "gb"]],
    });
    await mount();
    await screen.findByText("Habesha kemis");
    expect(screen.getByLabelText("Community: Ethiopians in US. Change community")).toBeTruthy();

    await switchCountry("the United States", "🇬🇧 United Kingdom");
    await waitFor(() => expect(lastSearch()).toContain("marketCountryId=gb"));
    expect(screen.getByLabelText("Community: Ethiopians in UK. Change community")).toBeTruthy();
    expect(lastSearch()).toContain("communityId=c-gb");
    expect(lastSearch()).not.toContain("communityId=c-home");
  });

  it("never keeps the old country's community: Canada starts on all communities", async () => {
    catalogue = { ca: [eth("ca-chn", "Chinese in Canada", "ca", "cn"), eth("ca-eth", "Ethiopians in Canada", "ca")] };
    await mount();
    await screen.findByText("Habesha kemis");
    expect(lastSearch()).toContain("communityId=c-home");

    await switchCountry("the United States", "🇨🇦 Canada");
    await waitFor(() => expect(lastSearch()).toContain("marketCountryId=ca"));
    expect(screen.getByLabelText("Community: all communities. Change community")).toBeTruthy();
    expect(screen.queryByText("Ethiopians in US")).toBeNull();
    expect(lastSearch()).not.toContain("communityId");
    expect(searchUrls().filter((url) => url.includes("marketCountryId=ca"))
      .every((url) => !url.includes("communityId"))).toBe(true);
  });

  it("lists the new country's communities, the buyer's own origin first, and filters by the one picked", async () => {
    catalogue = { ca: [eth("ca-chn", "Chinese in Canada", "ca", "cn"), eth("ca-eth", "Ethiopians in Canada", "ca")] };
    await mount();
    await screen.findByText("Habesha kemis");
    await switchCountry("the United States", "🇨🇦 Canada");
    await waitFor(() => expect(lastSearch()).toContain("marketCountryId=ca"));

    await fireEvent.press(screen.getByLabelText("Community: all communities. Change community"));
    await waitFor(() => expect(screen.getAllByRole("radio")).toHaveLength(3));
    expect(screen.getAllByRole("radio").map((row) => row.props.accessibilityLabel))
      .toEqual(["All communities", "Ethiopians in Canada", "Chinese in Canada"]);
    expect(screen.getByText("Every shop that sells in Canada")).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("Ethiopians in Canada"));
    await waitFor(() => expect(lastSearch()).toContain("communityId=ca-eth"));
    expect(SecureStore.setItemAsync).toHaveBeenCalledWith("dsp_shop_community_ca", "ca-eth");
  });

  it("remembers the community per country, so going back restores the home community", async () => {
    catalogue = { ca: [eth("ca-eth", "Ethiopians in Canada", "ca")] };
    await mount();
    await screen.findByText("Habesha kemis");
    await switchCountry("the United States", "🇨🇦 Canada");
    await waitFor(() => expect(lastSearch()).toContain("marketCountryId=ca"));
    await fireEvent.press(screen.getByLabelText("Community: all communities. Change community"));
    await fireEvent.press(await screen.findByLabelText("Ethiopians in Canada"));
    await waitFor(() => expect(lastSearch()).toContain("communityId=ca-eth"));

    await switchCountry("Canada", "🇺🇸 United States");
    await waitFor(() => expect(lastSearch()).toContain("marketCountryId=us"));
    expect(screen.getByLabelText("Community: Ethiopians in US. Change community")).toBeTruthy();
    expect(lastSearch()).toContain("communityId=c-home");
  });

  it("still works when the community catalogue can't be reached", async () => {
    mockClient.get.mockImplementation((url: string) => {
      if (url === "/api/v1/shop/markets") return Promise.resolve(markets);
      if (url.startsWith("/api/v1/taxonomy/communities?")) return Promise.reject(new Error("offline"));
      if (url.startsWith("/api/v1/shop/products?")) return Promise.resolve(searchResult);
      return Promise.resolve({ items: [], count: 0 });
    });
    await mount();
    await screen.findByText("Habesha kemis");
    await switchCountry("the United States", "🇨🇦 Canada");
    await waitFor(() => expect(lastSearch()).toContain("marketCountryId=ca"));
    expect(screen.getByLabelText("Community: all communities. Change community")).toBeTruthy();
  });
});

describe("Shop home: applied filters", () => {
  const apply = async (selection: { categoryId: string | null; sort: string; condition: string | null }) => {
    const element = mockDrawer as React.ReactElement<{ discovery: { onApply: (s: typeof selection) => void } }>;
    await act(async () => { element.props.discovery.onApply(selection); });
  };

  it("shows nothing for the category row and no chips while no filter is applied", async () => {
    await mount();
    await screen.findByText("Habesha kemis");
    await waitFor(() => expect(mockClient.get).toHaveBeenCalledWith(
      expect.stringContaining("/api/v1/shop/categories"), expect.anything()));
    expect(screen.queryByText("Clothing")).toBeNull();
    expect(screen.queryByLabelText("Applied filters")).toBeNull();
  });

  it("shows each drawer filter as a removable chip, the category by name", async () => {
    await mount();
    await screen.findByText("Habesha kemis");
    await waitFor(() => expect(mockClient.get).toHaveBeenCalledWith(
      expect.stringContaining("/api/v1/shop/categories"), expect.anything()));
    await apply({ categoryId: "cat-1", sort: "PRICE_ASC", condition: "LIKE_NEW" });

    const row = await screen.findByLabelText("Applied filters");
    expect(within(row).getByText("Clothing")).toBeTruthy();
    expect(within(row).getByText("Like new")).toBeTruthy();
    expect(within(row).getByText("Price: low to high")).toBeTruthy();
    await waitFor(() => {
      expect(lastSearch()).toContain("categoryId=cat-1");
      expect(lastSearch()).toContain("sort=PRICE_ASC");
    });

    await fireEvent.press(screen.getByLabelText("Remove Clothing category filter"));
    await waitFor(() => expect(lastSearch()).not.toContain("categoryId"));
    expect(screen.queryByLabelText("Remove Clothing category filter")).toBeNull();
    expect(screen.getByLabelText("Remove Like new condition filter")).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("Remove Like new condition filter"));
    await fireEvent.press(screen.getByLabelText("Remove sort: Price: low to high"));
    await waitFor(() => expect(screen.queryByLabelText("Applied filters")).toBeNull());
  });
});

describe("Shop home: empty states", () => {
  it("explains an empty community and offers all communities", async () => {
    searchResult = { items: [], nextCursor: null };
    await mount();
    expect(await screen.findByText("Nothing here yet")).toBeTruthy();
    expect(screen.getByText(/No shops linked to Ethiopians in US have items for sale in the United States yet/)).toBeTruthy();

    searchResult = { items: [CARD], nextCursor: null };
    await fireEvent.press(screen.getByLabelText("Show all communities"));
    expect(await screen.findByText("Habesha kemis")).toBeTruthy();
    expect(lastSearch()).not.toContain("communityId");
  });

  it("names the country, with 'the', when all communities show nothing", async () => {
    mockSession = sessionWith({ home: null, active: null, communities: [] });
    searchResult = { items: [], nextCursor: null };
    await mount();
    expect(await screen.findByText("Nothing for sale in the United States yet")).toBeTruthy();
    expect(screen.queryByLabelText("Show all communities")).toBeNull();
  });
});
