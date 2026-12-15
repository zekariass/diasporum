/**
 * Shop fixes: discount code creation, market selection and fallbacks, stale-search race,
 * product availability, checkout phone/postcode/blocking messages, and manual dispatch.
 */
import React from "react";
import { Alert } from "react-native";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import * as SecureStore from "expo-secure-store";

import BrowseScreen from "@/features/shop/screens/browse-screen";
import ProductDetailScreen from "@/features/shop/screens/product-detail-screen";
import CheckoutScreen from "@/features/shop/screens/checkout-screen";
import SellerOrderDetailScreen from "@/features/shop/screens/seller-order-detail-screen";
import { SellerDiscountsPanel } from "@/features/shop/components/seller-discounts-panel";
import { resetChosenMarketForTests } from "@/features/shop/services/market-preference";
import { createShopApi } from "@/features/shop/services/shop-api";

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), navigate: jest.fn(), canGoBack: jest.fn(() => true) };
const mockClient = { get: jest.fn(), post: jest.fn(), put: jest.fn(), patch: jest.fn(), delete: jest.fn() };
let mockParams: Record<string, string> = {};

jest.mock("@/global.css", () => ({}));
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
jest.mock("expo-crypto", () => ({ randomUUID: () => "key-1" }));
jest.mock("expo-web-browser", () => ({}));
jest.mock("expo-linking", () => ({ openURL: jest.fn() }));
jest.mock("@react-native-community/datetimepicker", () => ({ __esModule: true, default: () => null }));
jest.mock("expo-secure-store", () => ({
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn(async () => {}),
  deleteItemAsync: jest.fn(async () => {}),
}));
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
jest.mock("@/core/session/session-provider", () => {
  const session = {
    me: { id: "me" },
    activeCommunityId: "community-1",
    memberships: [{ communityId: "community-1", status: "ACTIVE" }],
    access: {
      defaultCommunityId: "community-1",
      communities: [{ communityId: "community-1", communityName: "Ethiopians in UK", accessType: "DEFAULT",
        originCountryId: "et", destinationCountryId: "gb", modules: {} }],
    },
    profile: { currentCountryId: "gb", displayName: "Sara T." },
  };
  return { useSession: () => ({ apiClient: mockClient, session }) };
});
jest.mock("@/features/shop/services/payment-session", () => ({ openOrderPayment: jest.fn() }));

const gbp = (amountMinor: number) => ({ amountMinor, currencyCode: "GBP", exponent: 2 });
const MARKET = { countryId: "gb", countryName: "United Kingdom", iso2: "GB", flagEmoji: null, defaultCurrency: "GBP", marketStatus: "ACTIVE" };
const KENYA = { countryId: "ke", countryName: "Kenya", iso2: "KE", flagEmoji: null, defaultCurrency: "KES", marketStatus: "ACTIVE" };
const card = (id: string, name: string) => ({
  id, shopId: "s1", shopName: "Tsion Crafts", name, brand: null, condition: "NEW", imageMediaId: null,
  imageUrl: null, price: gbp(8500), compareAtPrice: null, variantSummary: null, favouriteCount: 0,
  favourited: false, available: true, publishedAt: "2026-01-01T00:00:00Z",
});
const PRODUCT = {
  id: "p1",
  shop: { shopId: "s1", shopName: "Tsion Crafts", logoUrl: null, sellerType: "INDIVIDUAL", sellerVerificationStatus: "UNVERIFIED", ratingAverage: 4.9, ratingCount: 212 },
  name: "Habesha kemis", description: "Hand-spun cotton.", brand: null, condition: "NEW", media: [],
  variants: [{ id: "v-m", label: "M", price: gbp(8500), available: true }],
  variantAxes: [],
  marketAvailability: { status: "ENABLED", purchasable: true, reason: null },
  shipping: { handlingMinDays: 1, handlingMaxDays: 2, methods: [] }, favourited: false,
};

function mount(element: React.ReactElement) {
  return render(
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
      {element}
    </SafeAreaProvider>,
  );
}

let markets: unknown[] | Error = [MARKET];
let searchHandler: (url: string) => Promise<unknown> = () => Promise.resolve({ items: [], nextCursor: null });
let productResponse: unknown = PRODUCT;

beforeEach(() => {
  jest.clearAllMocks();
  resetChosenMarketForTests();
  mockParams = {};
  markets = [MARKET];
  productResponse = PRODUCT;
  searchHandler = () => Promise.resolve({ items: [], nextCursor: null });
  mockClient.get.mockImplementation((url: string) => {
    if (url === "/api/v1/shop/markets") return markets instanceof Error ? Promise.reject(markets) : Promise.resolve(markets);
    if (url.startsWith("/api/v1/shop/categories")) return Promise.resolve([]);
    if (url.startsWith("/api/v1/shop/products/p1/reviews")) return Promise.resolve({ items: [], nextCursor: null });
    if (url.startsWith("/api/v1/shop/products/p1?")) return Promise.resolve(productResponse);
    if (url.startsWith("/api/v1/shop/products?")) return searchHandler(url);
    if (url.startsWith("/api/v1/shop/me/cart/count")) return Promise.resolve({ count: 0 });
    if (url === "/api/v1/shop/me/addresses") return Promise.resolve([{ id: "a1", formatted: "1 Test Rd" }]);
    return Promise.resolve({ items: [], messages: 0 });
  });
  mockClient.post.mockResolvedValue({});
});

describe("Shop discount codes", () => {
  const api = () => createShopApi(mockClient as never);
  const panel = (currency = "GBP") =>
    mount(<SellerDiscountsPanel api={api()} shopId="shop-1" discounts={[]} currency={currency}
      supportedCurrencies={[currency]} onChange={jest.fn()} />);

  it("creates a percentage code with a start/end window and the shop currency", async () => {
    await panel();
    await fireEvent.changeText(screen.getByPlaceholderText("Code (e.g. SAVE10)"), "save10");
    await fireEvent.changeText(screen.getByPlaceholderText("Percent off (e.g. 10)"), "10");
    await fireEvent.press(screen.getByLabelText("Create code"));

    await waitFor(() => expect(mockClient.post).toHaveBeenCalledTimes(1));
    const [url, body] = mockClient.post.mock.calls[0];
    expect(url).toBe("/api/v1/shop/seller/shops/shop-1/discounts");
    expect(body).toMatchObject({
      code: "SAVE10", discountType: "PERCENTAGE", discountValue: 10, currencyCode: "GBP",
      minimumOrderAmountMinor: null, totalUsageLimit: null,
    });
    expect(Date.parse(body.endsAt)).toBeGreaterThan(Date.parse(body.startsAt));
  });

  it("sends FIXED_AMOUNT in the currency's minor units (JPY has none) and no value for free shipping", async () => {
    await panel("JPY");
    await fireEvent.changeText(screen.getByPlaceholderText("Code (e.g. SAVE10)"), "yen500");
    await fireEvent.press(screen.getByText("Amount off"));
    await fireEvent.changeText(screen.getByPlaceholderText("Amount off (e.g. 5.00)"), "500");
    await fireEvent.changeText(screen.getByPlaceholderText("Min order (optional)"), "3000");
    await fireEvent.press(screen.getByLabelText("Create code"));
    await waitFor(() => expect(mockClient.post).toHaveBeenCalledTimes(1));
    expect(mockClient.post.mock.calls[0][1]).toMatchObject({
      discountType: "FIXED_AMOUNT", discountValue: 500, currencyCode: "JPY", minimumOrderAmountMinor: 3000,
    });

    mockClient.post.mockClear();
    await fireEvent.press(screen.getByText("Free shipping"));
    await fireEvent.changeText(screen.getByPlaceholderText("Code (e.g. SAVE10)"), "freeship");
    await fireEvent.press(screen.getByLabelText("Create code"));
    await waitFor(() => expect(mockClient.post).toHaveBeenCalledTimes(1));
    expect(mockClient.post.mock.calls[0][1]).toMatchObject({ discountType: "FREE_SHIPPING", discountValue: null });
  });

  it("explains a bad form instead of sending a request the backend would reject", async () => {
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    await panel();
    await fireEvent.press(screen.getByLabelText("Create code"));
    expect(alert).toHaveBeenCalledWith("Check the discount code", expect.stringContaining("3–64"));
    expect(mockClient.post).not.toHaveBeenCalled();
  });
});

describe("Shop market selection", () => {
  it("shows an empty state, not a spinner, when no market is open — and can retry", async () => {
    markets = [];
    await mount(<BrowseScreen />);
    expect(await screen.findByText("The shop isn't open in your country yet")).toBeTruthy();

    markets = [MARKET];
    await fireEvent.press(screen.getByLabelText("Check again"));
    expect(await screen.findByLabelText("Shopping in the United Kingdom. Change country")).toBeTruthy();
  });

  it("shows an error state with retry when markets fail to load", async () => {
    markets = new Error("offline");
    await mount(<BrowseScreen />);
    expect(await screen.findByText("Something went wrong")).toBeTruthy();
    expect(screen.getByLabelText("Try again")).toBeTruthy();
  });

  it("lets the buyer pick a market, searches in it and remembers the choice", async () => {
    markets = [MARKET, KENYA];
    await mount(<BrowseScreen />);
    await fireEvent.press(await screen.findByLabelText("Shopping in the United Kingdom. Change country"));
    expect(screen.getByText("KES")).toBeTruthy();
    await fireEvent.press(screen.getByText("Kenya"));

    await waitFor(() =>
      expect(mockClient.get).toHaveBeenCalledWith(expect.stringContaining("marketCountryId=ke"), { authenticated: true }),
    );
    expect(await screen.findByLabelText("Shopping in Kenya. Change country")).toBeTruthy();
    expect(SecureStore.setItemAsync).toHaveBeenCalledWith("dsp_shop_market", "ke");
  });
});

describe("Shop browse stale responses", () => {
  it("ignores a slow response for filters the buyer has already left", async () => {
    let releaseFirst: (value: unknown) => void = () => {};
    searchHandler = (url) => {
      if (!url.includes("communityId=")) {
        return Promise.resolve({ items: [card("p2", "Community jacket")], nextCursor: null });
      }
      return new Promise((resolve) => { releaseFirst = resolve; });
    };
    await mount(<BrowseScreen />);
    await waitFor(() => expect(mockClient.get).toHaveBeenCalledWith(
      expect.stringContaining("/api/v1/shop/products?"), { authenticated: true }));

    // The first search is for the default community (community-1) and never resolves; switching the
    // community picker to "All communities" starts a fresh one that does.
    await fireEvent.press(await screen.findByLabelText("Community: Ethiopians in UK. Change community"));
    await fireEvent.press(screen.getByLabelText("All communities"));
    expect(await screen.findByText("Community jacket")).toBeTruthy();

    await act(async () => {
      releaseFirst({ items: [card("p1", "Stale scarf")], nextCursor: null });
    });
    expect(screen.getByText("Community jacket")).toBeTruthy();
    expect(screen.queryByText("Stale scarf")).toBeNull();
  });
});

describe("Shop product page", () => {
  it("disables buying and says why when the market can't purchase it", async () => {
    mockParams = { id: "p1", market: "gb" };
    productResponse = { ...PRODUCT, marketAvailability: { status: "UNAVAILABLE", purchasable: false, reason: "NO_PRICE_FOR_MARKET" } };
    await mount(<ProductDetailScreen />);

    expect(await screen.findByText("This item doesn't have a price for your country yet.")).toBeTruthy();
    const button = screen.getByLabelText("Unavailable");
    expect(button).toBeDisabled();
    await fireEvent.press(button);
    expect(mockClient.post).not.toHaveBeenCalled();
  });

  it("falls back to the buyer's market for a link without ?market=, instead of spinning", async () => {
    mockParams = { id: "p1" };
    await mount(<ProductDetailScreen />);

    expect(await screen.findByText("Habesha kemis")).toBeTruthy();
    expect(mockClient.get).toHaveBeenCalledWith(
      "/api/v1/shop/products/p1?marketCountryId=gb", { authenticated: true });
    expect(screen.getByLabelText("Add to cart")).toBeEnabled();
  });

  it("says so when there is no market to fall back to", async () => {
    mockParams = { id: "p1" };
    markets = [];
    await mount(<ProductDetailScreen />);
    expect(await screen.findByText("The shop isn't open in your country yet.")).toBeTruthy();
  });
});

describe("Shop checkout details", () => {
  const quote = (extra: Record<string, unknown> = {}) => ({
    checkoutSessionId: "q1", groups: [], blockingIssues: [], canPlaceOrder: false, paymentMethods: [],
    totals: { subtotal: gbp(8500), discount: gbp(0), shipping: gbp(399), tax: gbp(0), total: gbp(8899) },
    ...extra,
  });

  it("sends the optional phone as E.164 and holds the quote back on a malformed one", async () => {
    mockParams = { market: "gb" };
    mockClient.post.mockResolvedValue(quote());
    await mount(<CheckoutScreen />);
    await waitFor(() => expect(mockClient.post).toHaveBeenCalledTimes(1));
    expect(mockClient.post.mock.calls[0][1]).not.toHaveProperty("phone");
    expect(screen.getByText("Couriers may call this number if there is a problem delivering.")).toBeTruthy();

    mockClient.post.mockClear();
    await fireEvent.changeText(screen.getByLabelText("Phone number"), "07700 900123");
    await fireEvent(screen.getByLabelText("Phone number"), "endEditing");
    expect(screen.getByText("Use the international format, e.g. +44 7700 900123.")).toBeTruthy();
    expect(mockClient.post).not.toHaveBeenCalled();

    await fireEvent.changeText(screen.getByLabelText("Phone number"), "+44 7700 900123");
    await fireEvent(screen.getByLabelText("Phone number"), "endEditing");
    await waitFor(() => expect(mockClient.post).toHaveBeenCalledWith(
      "/api/v1/shop/me/checkout/quote",
      expect.objectContaining({ phone: "+447700900123" }),
      { authenticated: true },
    ));
  });

  it("saves a new address without a postcode", async () => {
    mockParams = { market: "gb" };
    mockClient.post.mockImplementation((url: string) =>
      Promise.resolve(url.endsWith("/addresses") ? { id: "a2", formatted: "9 New St, Dubai" } : quote()));
    await mount(<CheckoutScreen />);
    await fireEvent.press(await screen.findByText("Add a new address"));
    await fireEvent.changeText(screen.getByPlaceholderText("Address line 1"), "9 New St");
    await fireEvent.changeText(screen.getByPlaceholderText("City"), "Dubai");
    expect(screen.getByPlaceholderText("Postcode (if any)")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Save address"));

    await waitFor(() => expect(mockClient.post).toHaveBeenCalledWith(
      "/api/v1/shop/me/addresses",
      { countryId: "gb", line1: "9 New St", line2: null, city: "Dubai", region: null, postalCode: null },
      { authenticated: true },
    ));
  });

  it("names the shop in blocking issues instead of showing raw codes", async () => {
    mockParams = { market: "gb" };
    mockClient.post.mockResolvedValue(quote({
      groups: [{ shopId: "s1", shopName: "Tsion Crafts", items: [], shippingOptions: [], selectedOptionKey: null }],
      blockingIssues: ["SHIPPING_UNAVAILABLE:Tsion Crafts", "PAYMENT_UNAVAILABLE:CROSS_BORDER_CORRIDOR_NOT_APPROVED"],
    }));
    await mount(<CheckoutScreen />);

    expect(await screen.findByText("• Tsion Crafts doesn't deliver to this address.")).toBeTruthy();
    expect(screen.getByText("• Tsion Crafts can't sell into your country yet.")).toBeTruthy();
    expect(screen.queryByText(/SHIPPING_UNAVAILABLE/)).toBeNull();
  });
});

describe("Seller manual dispatch", () => {
  const order = {
    id: "so1", sellerOrderNumber: "SO-1", status: "PROCESSING", customerDisplayName: "Sara T.",
    shippingMethodName: null,
    items: [{ id: "oi1", quantity: 2, shippedQuantity: 0, productName: "Kemis", lineTotal: gbp(17000) }],
    subtotal: gbp(17000), discount: gbp(0), shipping: gbp(0), tax: gbp(0), financeVisible: false, commission: null,
    sellerNet: null, shippingAddress: null, allowedActions: ["CREATE_SHIPMENT"], shipments: [], returns: [],
  };

  it("requires a carrier and treats the tracking number as optional", async () => {
    mockParams = { shopId: "shop-1", orderId: "so1" };
    mockClient.get.mockResolvedValue(order);
    mockClient.post.mockResolvedValue({ id: "sh1" });
    await mount(<SellerOrderDetailScreen />);

    const button = await screen.findByLabelText("Mark shipped (manual)");
    expect(button).toBeDisabled();
    await fireEvent.changeText(screen.getByLabelText("Tracking number"), "trk123");
    expect(screen.getByLabelText("Mark shipped (manual)")).toBeDisabled();

    await fireEvent.changeText(screen.getByLabelText("Tracking number"), "");
    await fireEvent.changeText(screen.getByLabelText("Carrier"), "DHL");
    expect(screen.getByLabelText("Mark shipped (manual)")).toBeEnabled();
    await fireEvent.press(screen.getByLabelText("Mark shipped (manual)"));

    await waitFor(() => expect(mockClient.post).toHaveBeenCalledWith(
      "/api/v1/shop/seller/shops/shop-1/orders/so1/shipments",
      expect.objectContaining({ mode: "EXTERNAL", carrierName: "DHL", trackingNumber: null }),
      { authenticated: true },
    ));
  });
});
