/**
 * Shop screens in the concept layout: the header's cart count and menu, Browse's filters
 * button, product detail's round actions and pinned "Message seller", the cart's per-shop
 * card and summary, and the Sell section for new and existing sellers.
 */
import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import BrowseScreen from "@/features/shop/screens/browse-screen";
import { ShopHeader } from "@/features/shop/components/shop-header";
import ProductDetailScreen from "@/features/shop/screens/product-detail-screen";
import CartScreen from "@/features/shop/screens/cart-screen";
import SellScreen from "@/features/shop/screens/sell-screen";
import type { Cart } from "@/features/shop/types/shop-types";

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), navigate: jest.fn(), canGoBack: jest.fn(() => true) };
const mockClient = { get: jest.fn(), post: jest.fn(), put: jest.fn(), patch: jest.fn(), delete: jest.fn() };
const mockOpenRight = jest.fn();
let mockParams: Record<string, string> = {};

jest.mock("@/global.css", () => ({}));
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
jest.mock("expo-crypto", () => ({ randomUUID: () => "key-1" }));
jest.mock("expo-web-browser", () => ({}));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(async () => null), setItemAsync: jest.fn(async () => {}), deleteItemAsync: jest.fn(async () => {}) }));
jest.mock("expo-router", () => {
  const ReactActual = jest.requireActual<typeof import("react")>("react");
  return {
    useRouter: () => mockRouter,
    router: mockRouter,
    useLocalSearchParams: () => mockParams,
    usePathname: () => "/shop/browse",
    useFocusEffect: (effect: () => void) => ReactActual.useEffect(effect, [effect]),
  };
});
jest.mock("@/core/navigation/drawer-context", () => ({
  useNavigationDrawers: () => ({ openRight: mockOpenRight, close: jest.fn() }),
}));
jest.mock("@/core/navigation/feature-right-drawer", () => ({ useFeatureRightDrawer: () => {} }));
jest.mock("@/core/session/session-provider", () => {
  const session = {
    me: { id: "me" },
    activeCommunityId: null,
    memberships: [],
    access: { defaultCommunityId: null, communities: [] },
    profile: { currentCountryId: "gb", displayName: "Sara T." },
  };
  return { useSession: () => ({ apiClient: mockClient, session }) };
});
jest.mock("@/features/shop/services/payment-session", () => ({ openOrderPayment: jest.fn() }));

const gbp = (amountMinor: number) => ({ amountMinor, currencyCode: "GBP", exponent: 2 });
const MARKET = { countryId: "gb", countryName: "United Kingdom", iso2: "GB", flagEmoji: null, defaultCurrency: "GBP", marketStatus: "ACTIVE" };
const CARD = {
  id: "p1", shopId: "s1", shopName: "Tsion Crafts", name: "Habesha kemis", brand: null,
  condition: "LIKE_NEW", imageMediaId: null, imageUrl: null, price: gbp(8500), compareAtPrice: null,
  variantSummary: null, favouriteCount: 0, favourited: false, available: true, publishedAt: "2026-01-01T00:00:00Z",
};
const PRODUCT = {
  id: "p1",
  shop: { shopId: "s1", shopName: "Tsion Crafts", logoUrl: null, sellerType: "INDIVIDUAL", sellerVerificationStatus: "UNVERIFIED", ratingAverage: null, ratingCount: 0 },
  category: { id: "cat-1", name: "Clothing" },
  name: "Habesha kemis", description: "Hand-spun cotton.", brand: "Tsion", condition: "NEW", media: [],
  variants: [{ id: "v-m", label: "M", price: gbp(8500), available: true }],
  variantAxes: [],
  marketAvailability: { status: "AVAILABLE", purchasable: true, reason: null },
  shipping: { handlingMinDays: null, handlingMaxDays: null, methods: [] },
  favourited: false, tags: ["Handmade"],
};
const CART: Cart = {
  id: "c1", marketCountryId: "gb", currencyCode: "GBP",
  groups: [
    { shopId: "s1", shopName: "Tsion Crafts", logoMediaId: null, logoUrl: null, subtotal: gbp(8500), deliveryFrom: null,
      items: [{ id: "i1", productId: "p1", variantId: "v-m", productName: "Habesha kemis", variantLabel: "Size M",
        imageMediaId: null, imageUrl: null, quantity: 2, unitPrice: gbp(8500), lineTotal: gbp(17000), availableQuantity: 5, issue: null }] },
    { shopId: "s2", shopName: "Meron's Kitchen", logoMediaId: null, logoUrl: null, subtotal: gbp(600), deliveryFrom: null,
      items: [{ id: "i2", productId: "p2", variantId: "v-2", productName: "Berbere", variantLabel: "",
        imageMediaId: null, imageUrl: null, quantity: 1, unitPrice: gbp(600), lineTotal: gbp(600), availableQuantity: 5, issue: null }] },
  ],
  itemCount: 3, subtotal: gbp(17600), hasIssues: false, otherCurrencyCarts: [],
};
const STEPS = [{ key: "seller", label: "Seller details", status: "PENDING", detail: null }];
let onboarding: unknown = {};

beforeEach(() => {
  jest.clearAllMocks();
  mockParams = {};
  onboarding = { sellers: [], eligibleBusinesses: [], shops: [], onboardingMarkets: [MARKET], steps: STEPS };
  mockClient.get.mockImplementation((url: string) => {
    if (url === "/api/v1/shop/markets") return Promise.resolve([MARKET]);
    if (url.startsWith("/api/v1/shop/categories")) return Promise.resolve([]);
    if (url.startsWith("/api/v1/shop/products/p1/reviews")) return Promise.resolve({ items: [], nextCursor: null });
    if (url.startsWith("/api/v1/shop/products/p1?")) return Promise.resolve(PRODUCT);
    if (url.startsWith("/api/v1/shop/products?")) return Promise.resolve({ items: [CARD], nextCursor: null });
    if (url.startsWith("/api/v1/shop/me/cart/count")) return Promise.resolve({ count: 3 });
    if (url.startsWith("/api/v1/shop/me/cart?")) return Promise.resolve(CART);
    if (url === "/api/v1/shop/seller/onboarding") return Promise.resolve(onboarding);
    return Promise.resolve({ items: [], messages: 0 });
  });
  mockClient.post.mockResolvedValue({});
  mockClient.put.mockResolvedValue(CART);
});

function mount(element: React.ReactElement) {
  return render(
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
      {element}
    </SafeAreaProvider>,
  );
}

describe("Shop header and browse", () => {
  it("opens the cart and the shop menu from the header", async () => {
    await mount(<ShopHeader />);
    await fireEvent.press(await screen.findByLabelText("Cart, 3 items"));
    expect(mockRouter.push).toHaveBeenCalledWith("/(app)/shop/cart");
    expect(screen.getByText("3")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Shop menu"));
    expect(mockOpenRight).toHaveBeenCalled();
  });

  it("opens the filters from the button beside search and shows the shop and condition on cards", async () => {
    await mount(<BrowseScreen />);
    expect(await screen.findByText("Tsion Crafts · Like new")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Filters"));
    expect(mockOpenRight).toHaveBeenCalled();
  });

  it("searches on submit and clears the results with the clear button", async () => {
    await mount(<BrowseScreen />);
    await screen.findByText("Habesha kemis");
    const search = screen.getByLabelText("Search products and sellers");
    await fireEvent.changeText(search, "kemis");
    await fireEvent(search, "submitEditing");
    expect(await screen.findByText("Results for “kemis”")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Clear search"));
    expect(await screen.findByText("For sale in the United Kingdom")).toBeTruthy();
  });
});

describe("Product detail actions", () => {
  beforeEach(() => {
    mockParams = { id: "p1", market: "gb" };
  });

  it("shows the category, condition and tag pills, saves from the header and messages the seller", async () => {
    await mount(<ProductDetailScreen />);
    expect(await screen.findByText("Clothing · Tsion")).toBeTruthy();
    expect(screen.getByText("New")).toBeTruthy();
    expect(screen.getByText("Handmade")).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("Add to favourites"));
    await waitFor(() => expect(mockClient.post).toHaveBeenCalledWith("/api/v1/shop/me/wishlist/p1", {}, { authenticated: true }));
    expect(screen.getByLabelText("Remove from favourites")).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("Message seller"));
    expect(mockRouter.push).toHaveBeenCalledWith("/(app)/shop/message?productId=p1");
    await fireEvent.press(screen.getByLabelText("Visit Tsion Crafts"));
    expect(mockRouter.push).toHaveBeenCalledWith("/(app)/shop/shop/s1?market=gb");
  });
});

describe("Cart", () => {
  it("counts items and sellers, groups lines per shop and steps a quantity down", async () => {
    await mount(<CartScreen />);
    expect(await screen.findByText("2 items from 2 sellers")).toBeTruthy();
    expect(screen.getByLabelText("Visit Tsion Crafts")).toBeTruthy();
    expect(screen.getByLabelText("Visit Meron's Kitchen")).toBeTruthy();
    expect(screen.getByText("£176.00")).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("Decrease quantity of Habesha kemis"));
    await waitFor(() => expect(mockClient.put).toHaveBeenCalledWith(
      "/api/v1/shop/me/cart/items/i1", { quantity: 1, marketCountryId: "gb" }, { authenticated: true }));
    expect(screen.getByLabelText("Remove Berbere")).toBeTruthy();
  });

  it("locks a line's stepper until its change is saved, so a double tap sends one change", async () => {
    let finish: (cart: Cart) => void = () => {};
    mockClient.put.mockImplementationOnce(() => new Promise<Cart>((resolve) => { finish = resolve; }));
    await mount(<CartScreen />);
    const increase = await screen.findByLabelText("Increase quantity of Habesha kemis");

    await fireEvent.press(increase);
    await fireEvent.press(increase);
    expect(mockClient.put).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText("Increase quantity of Habesha kemis")).toBeDisabled();
    // Other lines stay usable meanwhile.
    expect(screen.getByLabelText("Remove Berbere")).toBeEnabled();

    finish(CART);
    await waitFor(() => expect(screen.getByLabelText("Increase quantity of Habesha kemis")).toBeEnabled());
  });
});

describe("Sell section", () => {
  it("walks a new seller through setup and starts selling", async () => {
    await mount(<SellScreen />);
    expect(await screen.findByText("Sell on Diasporum")).toBeTruthy();
    expect(screen.getByText("Seller setup")).toBeTruthy();
    expect(screen.getByText("Seller details")).toBeTruthy();
    expect(screen.getByLabelText("Start selling")).toBeEnabled();
    await fireEvent.press(screen.getByText("Sell as a business instead"));
    expect(mockRouter.push).toHaveBeenCalledWith("/(app)/shop/seller/onboarding?type=business");
  });

  it("lists an existing seller's shops with a dashboard link and a new-listing shortcut", async () => {
    onboarding = {
      sellers: [], eligibleBusinesses: [], onboardingMarkets: [MARKET],
      steps: [{ key: "seller", label: "Seller details", status: "DONE", detail: null }],
      shops: [{ id: "shop-1", sellerId: "se1", sellerDisplayName: "Sara T.", sellerType: "INDIVIDUAL", sellerStatus: "ACTIVE",
        name: "Sara's shop", slug: "saras-shop", status: "ACTIVE", logoMediaId: null, logoUrl: null,
        primaryMarketCountryId: "gb", role: "OWNER", capabilities: [] }],
    };
    await mount(<SellScreen />);
    expect(await screen.findByText("Sara's shop")).toBeTruthy();
    expect(screen.queryByText("Seller setup")).toBeNull();

    await fireEvent.press(screen.getByLabelText("New listing"));
    expect(mockRouter.push).toHaveBeenCalledWith("/(app)/shop/seller/product-editor?shopId=shop-1");
    await fireEvent.press(screen.getByLabelText("Open Sara's shop"));
    expect(mockRouter.push).toHaveBeenCalledWith("/(app)/shop/seller?shopId=shop-1");
    expect(screen.getByText("Open a business shop")).toBeTruthy();
  });
});
