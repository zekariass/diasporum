/**
 * Shop buyer screens (Figma Shop section): discovery, product detail, cart and
 * the cart's promo code arriving at checkout.
 */
import React from "react";
import { Alert } from "react-native";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import BrowseScreen from "@/features/shop/screens/browse-screen";
import { ShopHeader } from "@/features/shop/components/shop-header";
import ProductDetailScreen from "@/features/shop/screens/product-detail-screen";
import CartScreen from "@/features/shop/screens/cart-screen";
import CheckoutScreen from "@/features/shop/screens/checkout-screen";
import { cartDelivery, deliveryLine } from "@/features/shop/utils/delivery";
import { ApiError } from "@/core/api/api-error";
import type { Cart, ShippingSummary } from "@/features/shop/types/shop-types";

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), navigate: jest.fn(), canGoBack: jest.fn(() => true) };
const mockClient = { get: jest.fn(), post: jest.fn(), put: jest.fn(), patch: jest.fn(), delete: jest.fn() };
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
const CARD = {
  id: "p1", shopId: "s1", shopName: "Tsion Crafts", name: "Habesha kemis", brand: null,
  condition: "NEW", imageMediaId: null, imageUrl: null, price: gbp(8500), compareAtPrice: null,
  variantSummary: null, favouriteCount: 0, favourited: false, available: true, publishedAt: "2026-01-01T00:00:00Z",
};
const SHIPPING: ShippingSummary = {
  handlingMinDays: 1,
  handlingMaxDays: 2,
  methods: [
    { name: "Royal Mail", methodType: "FLAT_RATE", shipsToMarket: true, price: gbp(399) },
    { name: "Courier", methodType: "SHIPPO_CALCULATED", shipsToMarket: true, price: null },
  ],
};
const PRODUCT = {
  id: "p1",
  shop: { shopId: "s1", shopName: "Tsion Crafts", logoUrl: null, sellerType: "INDIVIDUAL", sellerVerificationStatus: "UNVERIFIED", ratingAverage: 4.9, ratingCount: 212 },
  name: "Habesha kemis", description: "Hand-spun cotton.", brand: null, condition: "NEW", media: [],
  variants: [
    { id: "v-s", label: "S", price: gbp(8500), available: false },
    { id: "v-m", label: "M", price: gbp(8500), available: true },
  ],
  variantAxes: [{ definitionId: "d1", attributeKey: "size", label: "Size", options: [] }],
  marketAvailability: { status: "AVAILABLE", purchasable: true, reason: null },
  shipping: SHIPPING, favourited: false,
};
const CART: Cart = {
  id: "c1", marketCountryId: "gb", currencyCode: "GBP",
  groups: [{
    shopId: "s1", shopName: "Tsion Crafts", logoMediaId: null, logoUrl: null, subtotal: gbp(8500), deliveryFrom: gbp(399),
    items: [{ id: "i1", productId: "p1", variantId: "v-m", productName: "Habesha kemis", variantLabel: "Size M",
      imageMediaId: null, imageUrl: null, quantity: 1, unitPrice: gbp(8500), lineTotal: gbp(8500), availableQuantity: 5, issue: null }],
  }],
  itemCount: 1, subtotal: gbp(8500), hasIssues: false, otherCurrencyCarts: [],
};

beforeEach(() => {
  jest.clearAllMocks();
  mockParams = {};
  mockClient.get.mockImplementation((url: string) => {
    if (url === "/api/v1/shop/markets") return Promise.resolve([MARKET]);
    if (url.startsWith("/api/v1/shop/categories")) return Promise.resolve([{ id: "cat-1", name: "Clothing" }]);
    if (url.startsWith("/api/v1/shop/products/p1/reviews")) return Promise.resolve({ items: [], nextCursor: null });
    if (url.startsWith("/api/v1/shop/products/p1?")) return Promise.resolve(PRODUCT);
    if (url.startsWith("/api/v1/shop/products?")) return Promise.resolve({ items: [CARD], nextCursor: null });
    if (url.startsWith("/api/v1/shop/me/cart/count")) return Promise.resolve({ count: 2 });
    if (url.startsWith("/api/v1/shop/me/cart?")) return Promise.resolve(CART);
    if (url === "/api/v1/shop/me/addresses") return Promise.resolve([{ id: "a1", formatted: "1 Test Rd" }]);
    return Promise.resolve({ items: [], messages: 0 });
  });
  mockClient.post.mockResolvedValue({});
  mockClient.delete.mockResolvedValue({ ...CART, groups: [] });
});

function mount(element: React.ReactElement) {
  return render(
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
      {element}
    </SafeAreaProvider>,
  );
}

describe("Shop discovery", () => {
  it("lists items with their seller under the market heading and shows the cart count", async () => {
    // The cart lives in the marketplace header, shared by every shop section.
    await mount(
      <>
        <ShopHeader />
        <BrowseScreen />
      </>,
    );

    expect(await screen.findByText("Habesha kemis")).toBeTruthy();
    expect(screen.getByText("Tsion Crafts")).toBeTruthy();
    expect(screen.getByText("For sale in the United Kingdom")).toBeTruthy();
    expect(await screen.findByLabelText("Cart, 2 items")).toBeTruthy();
  });

  it("keeps the country picker out of any scroll container, so one tap reaches the sheet with the keyboard open", async () => {
    // A sheet rendered inside a ScrollView gets its touches through that ScrollView, which by default
    // spends the first tap closing the keyboard. The pickers sit in a plain row instead.
    await mount(<BrowseScreen />);
    const card = await screen.findByLabelText("Shopping in the United Kingdom. Change country");
    let node = card.parent;
    while (node && node.props.horizontal !== true) node = node.parent;
    expect(node).toBeNull();
  });

  it("starts in the member's community and drops the filter on 'All communities'", async () => {
    await mount(<BrowseScreen />);
    await screen.findByText("Habesha kemis");
    expect(mockClient.get).toHaveBeenCalledWith(
      expect.stringContaining("communityId=community-1"), { authenticated: true });
    expect(screen.getByText("From shops linked to Ethiopians in UK")).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("Community: Ethiopians in UK. Change community"));
    mockClient.get.mockClear();
    await fireEvent.press(screen.getByLabelText("All communities"));

    await waitFor(() => expect(mockClient.get).toHaveBeenCalledWith(
      expect.stringContaining("/api/v1/shop/products?"), { authenticated: true }));
    const search = mockClient.get.mock.calls.map(([url]) => url as string)
      .filter((url) => url.startsWith("/api/v1/shop/products?"));
    expect(search.length).toBeGreaterThan(0);
    for (const url of search) expect(url).not.toContain("communityId");
    expect(screen.queryByText(/From shops linked to/)).toBeNull();
  });

  it("has no category chip row and no 'My community' toggle on the main screen", async () => {
    await mount(<BrowseScreen />);
    await screen.findByText("Habesha kemis");
    await waitFor(() => expect(mockClient.get).toHaveBeenCalledWith(
      expect.stringContaining("/api/v1/shop/categories"), expect.anything()));
    expect(screen.queryByText("Clothing")).toBeNull();
    expect(screen.queryByLabelText("Clothing")).toBeNull();
    expect(screen.queryByLabelText("Only shops in my community")).toBeNull();
    expect(screen.queryByText("My community")).toBeNull();
    expect(screen.queryByLabelText("Applied filters")).toBeNull();
  });
});

describe("Shop product detail", () => {
  beforeEach(() => {
    mockParams = { id: "p1", market: "gb" };
  });

  it("shows seller facts and listed delivery, and adds the buyable option", async () => {
    await mount(<ProductDetailScreen />);

    expect(await screen.findByText("4.9 ★ (212) · Dispatches in 1–2 days")).toBeTruthy();
    expect(screen.getByText("SIZE")).toBeTruthy();
    expect(screen.getByText("Royal Mail · £3.99")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Delivery"));
    expect(screen.getByText("Priced at checkout")).toBeTruthy();

    // The sold-out first size is skipped.
    await fireEvent.press(screen.getByLabelText("Add to cart"));
    await waitFor(() =>
      expect(mockClient.post).toHaveBeenCalledWith(
        "/api/v1/shop/me/cart/items",
        expect.objectContaining({ variantId: "v-m", quantity: 1 }),
        { authenticated: true },
      ),
    );
  });
});

describe("Shop cart", () => {
  it("summarises with an estimated delivery and carries the promo code to checkout", async () => {
    await mount(<CartScreen />);

    expect(await screen.findByText("Delivery from")).toBeTruthy();
    expect(screen.getByText("£3.99")).toBeTruthy();
    expect(screen.getByText("£88.99")).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText("Promo code"), "save10");
    await fireEvent.press(screen.getByLabelText("Checkout"));

    expect(mockRouter.push).toHaveBeenCalledWith("/(app)/shop/checkout?market=gb&code=SAVE10");
  });

  it("removes a line when its last unit is taken off", async () => {
    await mount(<CartScreen />);

    await fireEvent.press(await screen.findByLabelText("Remove Habesha kemis"));

    await waitFor(() =>
      expect(mockClient.delete).toHaveBeenCalledWith(
        "/api/v1/shop/me/cart/items/i1?marketCountryId=gb",
        { authenticated: true },
      ),
    );
  });
});

describe("Shop checkout with a cart code", () => {
  it("drops a rejected code and still prices the order", async () => {
    mockParams = { market: "gb", code: "NOPE" };
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    mockClient.post.mockImplementation((url: string, body: { discountCodes?: string[] }) =>
      body.discountCodes?.length
        ? Promise.reject(new ApiError({ code: "VALIDATION_ERROR", httpStatus: 400, message: "DISCOUNT_CODE_INVALID", backendCode: "DISCOUNT_CODE_INVALID" }))
        : Promise.resolve({
            checkoutSessionId: "q1", groups: [], blockingIssues: [], canPlaceOrder: false, paymentMethods: [],
            totals: { subtotal: gbp(8500), discount: gbp(0), shipping: gbp(399), tax: gbp(0), total: gbp(8899) },
          }),
    );

    await mount(<CheckoutScreen />);

    expect(await screen.findByText("£88.99")).toBeTruthy();
    expect(alert).toHaveBeenCalledWith("Discount code not applied", expect.stringContaining("NOPE"));
    expect(screen.queryByText("Codes applied: NOPE")).toBeNull();
  });
});

describe("Shop checkout recipient", () => {
  it("prices a saved address using the buyer's name as the recipient", async () => {
    mockParams = { market: "gb" };
    mockClient.post.mockResolvedValue({
      checkoutSessionId: "q1", groups: [], blockingIssues: [], canPlaceOrder: false, paymentMethods: [],
      totals: { subtotal: gbp(8500), discount: gbp(0), shipping: gbp(399), tax: gbp(0), total: gbp(8899) },
    });
    await mount(<CheckoutScreen />);

    await waitFor(() =>
      expect(mockClient.post).toHaveBeenCalledWith(
        "/api/v1/shop/me/checkout/quote",
        expect.objectContaining({ shippingAddressId: "a1", recipientName: "Sara T." }),
        { authenticated: true },
      ),
    );
    expect(screen.getByDisplayValue("Sara T.")).toBeTruthy();
  });
});

describe("delivery wording", () => {
  it("never presents a partial sum as the cart's delivery", () => {
    const two = { ...CART, groups: [CART.groups[0], { ...CART.groups[0], shopId: "s2", deliveryFrom: null }] };
    expect(cartDelivery(two)).toBeNull();
    expect(cartDelivery(CART)?.amountMinor).toBe(399);
  });

  it("says when nothing reaches the buyer's country", () => {
    expect(deliveryLine({ ...SHIPPING, methods: [{ ...SHIPPING.methods[0], shipsToMarket: false }] }))
      .toBe("Doesn’t ship to your country");
  });
});
