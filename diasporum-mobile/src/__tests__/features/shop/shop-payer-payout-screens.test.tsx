/**
 * Payer country at checkout, shops whose seller can't take orders yet, and the bank / mobile money
 * payout form on the seller's earnings tab.
 */
import React from "react";
import { Alert } from "react-native";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import CartScreen from "@/features/shop/screens/cart-screen";
import CheckoutScreen from "@/features/shop/screens/checkout-screen";
import ProductDetailScreen from "@/features/shop/screens/product-detail-screen";
import SellerManageScreen from "@/features/shop/screens/seller-manage-screen";
import ShopPageScreen from "@/features/shop/screens/shop-page-screen";
import { resetChosenMarketForTests } from "@/features/shop/services/market-preference";
import { ApiError } from "@/core/api/api-error";

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), navigate: jest.fn(), canGoBack: jest.fn(() => true) };
const mockClient = { get: jest.fn(), post: jest.fn(), put: jest.fn(), patch: jest.fn(), delete: jest.fn() };
let mockParams: Record<string, string> = {};

jest.mock("@/global.css", () => ({}));
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
jest.mock("expo-crypto", () => ({ randomUUID: () => "key-1" }));
jest.mock("expo-web-browser", () => ({ openBrowserAsync: jest.fn(), WebBrowserPresentationStyle: { AUTOMATIC: "automatic" } }));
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
  const session = { me: { id: "me" }, activeCommunityId: "community-1", profile: { currentCountryId: "gb", displayName: "Sara T." } };
  return { useSession: () => ({ apiClient: mockClient, session }) };
});
jest.mock("@/features/shop/services/payment-session", () => ({ openOrderPayment: jest.fn() }));

const gbp = (amountMinor: number) => ({ amountMinor, currencyCode: "GBP", exponent: 2 });
const MARKET = { countryId: "gb", countryName: "United Kingdom", iso2: "GB", flagEmoji: null, defaultCurrency: "GBP", marketStatus: "ACTIVE" };
const COUNTRIES = {
  items: [
    { id: "c-gb", name: "United Kingdom", iso2: "GB", iso3: "GBR", demonym: "British", flagEmoji: null, active: true },
    { id: "c-et", name: "Ethiopia", iso2: "ET", iso3: "ETH", demonym: "Ethiopian", flagEmoji: null, active: true },
  ],
};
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

const alertSpy = jest.spyOn(Alert, "alert").mockImplementation(() => {});
const lastAlert = (title: string) => alertSpy.mock.calls.filter((c) => c[0] === title).at(-1);

beforeEach(() => {
  jest.clearAllMocks();
  resetChosenMarketForTests();
  mockParams = {};
  mockClient.get.mockImplementation((url: string) => {
    if (url === "/api/v1/shop/markets") return Promise.resolve([MARKET]);
    if (url.startsWith("/api/v1/taxonomy/countries")) return Promise.resolve(COUNTRIES);
    if (url === "/api/v1/shop/me/addresses") return Promise.resolve([{ id: "a1", formatted: "1 Test Rd" }]);
    return Promise.resolve({ items: [], messages: 0 });
  });
  mockClient.post.mockResolvedValue({});
});

describe("Checkout: paying from", () => {
  const quote = (extra: Record<string, unknown> = {}) => ({
    checkoutSessionId: "q1", groups: [{ shopId: "s1", shopName: "Tsion Crafts", items: [], shippingOptions: [], selectedOptionKey: null }],
    blockingIssues: [], canPlaceOrder: true, payerCountry: "GB",
    paymentMethods: [{ optionKey: "k-card", paymentMethod: "CARD", providerKey: "STRIPE" }],
    totals: { subtotal: gbp(8500), discount: gbp(0), shipping: gbp(399), tax: gbp(0), total: gbp(8899) },
    ...extra,
  });
  const quoteCalls = () => mockClient.post.mock.calls.filter((c) => c[0] === "/api/v1/shop/me/checkout/quote");

  it("shows the country the quote used and explains when to change it", async () => {
    mockParams = { market: "gb" };
    mockClient.post.mockResolvedValue(quote());
    await mount(<CheckoutScreen />);

    expect(await screen.findByLabelText("Paying from: United Kingdom")).toBeTruthy();
    expect(screen.getByText("Paying from another country? Choose where your card is from.")).toBeTruthy();
    // The first quote lets the backend choose.
    expect(quoteCalls()[0][1]).not.toHaveProperty("payerCountry");
  });

  it("prices the order again from the country the buyer picks, and pays from that country", async () => {
    mockParams = { market: "gb" };
    mockClient.post.mockImplementation((url: string, body: { payerCountry?: string }) => {
      if (url === "/api/v1/shop/me/checkout/quote") return Promise.resolve(quote({ payerCountry: body.payerCountry ?? "GB" }));
      return Promise.resolve({ orderId: "o1", orderNumber: "N1", status: "PENDING", paymentStatus: null, paymentUrl: null });
    });
    await mount(<CheckoutScreen />);
    await fireEvent.press(await screen.findByLabelText("Paying from: United Kingdom"));
    await fireEvent.press(await screen.findByLabelText("Ethiopia"));

    await waitFor(() => expect(quoteCalls().at(-1)![1]).toMatchObject({ payerCountry: "ET" }));
    expect(await screen.findByLabelText("Paying from: Ethiopia")).toBeTruthy();

    await fireEvent.press(await screen.findByLabelText(/^Pay /));
    await waitFor(() => expect(mockClient.post).toHaveBeenCalledWith(
      "/api/v1/shop/me/checkout/q1/place", { paymentOptionKey: "k-card", payerCountry: "ET" }, { authenticated: true }));
  });

  it("sends the quote's own payer country when the buyer didn't choose one", async () => {
    mockParams = { market: "gb" };
    mockClient.post.mockImplementation((url: string) => Promise.resolve(
      url === "/api/v1/shop/me/checkout/quote" ? quote({ payerCountry: "ET" })
        : { orderId: "o1", orderNumber: "N1", status: "PENDING", paymentStatus: null, paymentUrl: null }));
    await mount(<CheckoutScreen />);
    await fireEvent.press(await screen.findByLabelText(/^Pay /));
    await waitFor(() => expect(mockClient.post).toHaveBeenCalledWith(
      "/api/v1/shop/me/checkout/q1/place", { paymentOptionKey: "k-card", payerCountry: "ET" }, { authenticated: true }));
  });

  it("refreshes the options when the payer country changed under the buyer", async () => {
    mockParams = { market: "gb" };
    mockClient.post.mockImplementation((url: string) => url === "/api/v1/shop/me/checkout/quote"
      ? Promise.resolve(quote())
      : Promise.reject(ApiError.fromHttpResponse(409, { code: "CHECKOUT_PAYER_COUNTRY_CHANGED", message: "x" })));
    await mount(<CheckoutScreen />);
    const pay = await screen.findByLabelText(/^Pay /);
    const before = quoteCalls().length;
    await fireEvent.press(pay);

    await waitFor(() => expect(lastAlert("Order failed")?.[1]).toMatch(/payment options were refreshed/));
    await waitFor(() => expect(quoteCalls().length).toBeGreaterThan(before));
  });

  it("explains a country we can't take payments from instead of showing the code", async () => {
    mockParams = { market: "gb" };
    mockClient.post.mockResolvedValue(quote({
      canPlaceOrder: false, paymentMethods: [], payerCountry: "ET",
      blockingIssues: ["PAYMENT_UNAVAILABLE:NO_COLLECTION_ROUTE_FOR_PAYER_COUNTRY"],
    }));
    await mount(<CheckoutScreen />);
    expect(await screen.findByText("• We can't take payments from that country yet. Choose the country your card is from.")).toBeTruthy();
    expect(screen.queryByText(/NO_COLLECTION_ROUTE/)).toBeNull();
  });

  it("names the shop whose seller can't take orders yet", async () => {
    mockParams = { market: "gb" };
    mockClient.post.mockResolvedValue(quote({
      canPlaceOrder: false, paymentMethods: [], blockingIssues: ["SELLER_NOT_PAYABLE:Tsion Crafts"],
    }));
    await mount(<CheckoutScreen />);
    expect(await screen.findByText("• Tsion Crafts can't take orders yet. Remove its items from your cart to continue.")).toBeTruthy();
  });
});

describe("Shops whose seller can't take orders yet", () => {
  it("says so on the product page and keeps the buy button off", async () => {
    mockParams = { id: "p1", market: "gb" };
    mockClient.get.mockImplementation((url: string) => {
      if (url === "/api/v1/shop/markets") return Promise.resolve([MARKET]);
      if (url.startsWith("/api/v1/shop/products/p1/reviews")) return Promise.resolve({ items: [], nextCursor: null });
      if (url.startsWith("/api/v1/shop/products/p1?")) {
        return Promise.resolve({ ...PRODUCT, marketAvailability: { status: "ENABLED", purchasable: false, reason: "SELLER_NOT_PAYABLE" } });
      }
      return Promise.resolve({ items: [], messages: 0 });
    });
    await mount(<ProductDetailScreen />);

    expect(await screen.findByText("This shop can't take orders yet.")).toBeTruthy();
    expect(screen.getByLabelText("Unavailable")).toBeDisabled();
  });

  const wireShopPage = (extra: Record<string, unknown>) => {
    mockParams = { id: "s1", market: "gb" };
    const detail = {
      badge: { shopId: "s1", shopName: "Tsion Crafts", logoUrl: null, sellerType: "INDIVIDUAL", sellerVerificationStatus: "UNVERIFIED", ratingAverage: null, ratingCount: 0 },
      description: null, coverUrl: null, gallery: [], policies: {}, productCount: 0, publishedAt: null, communities: [], ...extra,
    };
    mockClient.get.mockImplementation((url: string) => {
      if (url === "/api/v1/shop/markets") return Promise.resolve([MARKET]);
      if (url === "/api/v1/shop/shops/s1") return Promise.resolve(detail);
      return Promise.resolve({ items: [], nextCursor: null });
    });
  };

  it("says so on the shop page", async () => {
    wireShopPage({ purchasable: false, unavailableReason: "SELLER_NOT_PAYABLE" });
    await mount(<ShopPageScreen />);
    expect(await screen.findByText("This shop can't take orders yet.")).toBeTruthy();
  });

  it("says nothing on the page of a shop that can sell", async () => {
    wireShopPage({ purchasable: true, unavailableReason: null });
    await mount(<ShopPageScreen />);
    await screen.findByText("Tsion Crafts");
    expect(screen.queryByText("This shop can't take orders yet.")).toBeNull();
  });

  it("flags the cart lines and keeps checkout off until they are removed", async () => {
    mockClient.get.mockImplementation((url: string) => {
      if (url === "/api/v1/shop/markets") return Promise.resolve([MARKET]);
      if (url.startsWith("/api/v1/shop/me/cart?")) {
        return Promise.resolve({
          id: "c1", marketCountryId: "gb", currencyCode: "GBP", itemCount: 1, subtotal: gbp(8500), hasIssues: true, otherCurrencyCarts: [],
          groups: [{ shopId: "s1", shopName: "Tsion Crafts", logoMediaId: null, logoUrl: null, subtotal: gbp(8500),
            items: [{ id: "i1", productId: "p1", variantId: "v-m", productName: "Habesha kemis", variantLabel: "M", imageMediaId: null,
              imageUrl: null, quantity: 1, unitPrice: gbp(8500), lineTotal: gbp(8500), availableQuantity: 5, issue: "SELLER_NOT_PAYABLE" }] }],
        });
      }
      return Promise.resolve({ items: [], messages: 0 });
    });
    await mount(<CartScreen />);

    expect(await screen.findByText("This shop can't take orders yet. Remove it to check out")).toBeTruthy();
    expect(screen.getByLabelText("Checkout")).toBeDisabled();
  });
});

describe("Seller bank or mobile money payout", () => {
  const SETTINGS = (accounts: unknown[] = []) => ({
    availableMethods: [
      { destinationType: "BANK_ACCOUNT", providerKey: "MANUAL_PAYOUT", providerDisplayName: "Manual payout", currencyCode: "GBP" },
      { destinationType: "MOBILE_MONEY", providerKey: "MANUAL_PAYOUT", providerDisplayName: "Manual payout", currencyCode: "GBP" },
    ],
    accounts, sellerInitiatedPayouts: false, holdDays: 7,
  });
  const ACCOUNT = {
    id: "pa1", destinationType: "BANK_ACCOUNT", providerKey: "MANUAL_PAYOUT", providerDisplayName: "Manual payout",
    currencyCode: "GBP", displayLabel: "Commercial Bank ****6789", verificationStatus: "PENDING_VERIFICATION",
    onboardingStatus: "COMPLETE", isDefault: false, eligibleForPayout: false, ineligibleReason: "ACCOUNT_PENDING_VERIFICATION",
    createdAt: "2026-12-01T00:00:00Z",
  };
  let settings: unknown = SETTINGS();

  const wire = () => {
    mockParams = { shopId: "shop-1", tab: "earnings" };
    mockClient.get.mockImplementation((url: string) => {
      if (url === "/api/v1/shop/seller/shops/shop-1/earnings") {
        return Promise.resolve({ shopId: "shop-1", sellerId: "se1", totals: [], transfers: [], payouts: [], paymentAccount: null, balances: [], blockedPayouts: [] });
      }
      if (url === "/api/v1/shop/seller/shops/shop-1/payment-account") return Promise.reject(new Error("none"));
      if (url === "/api/v1/shop/seller/shops/shop-1/payout-settings") return Promise.resolve(settings);
      if (url === "/api/v1/shop/seller/shops/shop-1") return Promise.resolve({ shop: { primaryMarketCountryId: "gb" }, capabilities: ["SHOP_ADMIN"] });
      if (url === "/api/v1/shop/markets") return Promise.resolve([MARKET]);
      return Promise.resolve({});
    });
  };
  beforeEach(() => { settings = SETTINGS(); wire(); });

  const openForm = async () => {
    await mount(<SellerManageScreen />);
    await fireEvent.press(await screen.findByLabelText("Add bank or mobile money payout"));
  };
  const registerCalls = () => mockClient.post.mock.calls.filter((c) => c[0] === "/api/v1/shop/seller/shops/shop-1/payout-accounts");

  it("offers the form when the backend offers the manual rail, and not as a bare method button", async () => {
    await mount(<SellerManageScreen />);
    expect(await screen.findByText("Bank or mobile money payout")).toBeTruthy();
    expect(screen.queryByText(/Manual payout/)).toBeNull();
  });

  it("offers nothing to add when the backend offers no payout method", async () => {
    settings = { ...SETTINGS(), availableMethods: [] };
    wire();
    await mount(<SellerManageScreen />);
    expect(await screen.findByText(/No payout method is available for your shop yet/)).toBeTruthy();
    expect(screen.getByText(/buyers won't be able to order from your shop/)).toBeTruthy();
    // The app can't know why nothing is offered, so it must not blame the seller's country.
    expect(screen.queryByText(/your country/)).toBeNull();
    expect(screen.queryByText("Bank or mobile money payout")).toBeNull();
  });

  it("sends the bank details in the shop's currency, then shows only the masked account and clears the number", async () => {
    await openForm();
    await fireEvent.changeText(screen.getByLabelText("Account holder name"), "Sara Tesfaye");
    await fireEvent.changeText(screen.getByLabelText("Bank name"), "Commercial Bank");
    await fireEvent.changeText(screen.getByLabelText("Account number or IBAN"), "1000 1234 56789");
    settings = SETTINGS([ACCOUNT]);
    await fireEvent.press(screen.getByLabelText("Save payout details"));

    await waitFor(() => expect(registerCalls()).toHaveLength(1));
    expect(registerCalls()[0][1]).toEqual({
      destinationType: "BANK_ACCOUNT", providerKey: "MANUAL_PAYOUT", currencyCode: "GBP",
      bankName: "Commercial Bank", accountHolderName: "Sara Tesfaye", accountNumber: "1000123456789",
    });

    expect(await screen.findByText(/Commercial Bank \*\*\*\*6789/)).toBeTruthy();
    expect(screen.getByText("Waiting for verification")).toBeTruthy();
    expect(screen.queryByDisplayValue("1000 1234 56789")).toBeNull();
    // Opening the form again starts empty: the number was not kept.
    await fireEvent.press(screen.getByLabelText("Add bank or mobile money payout"));
    expect(screen.getByLabelText("Account number or IBAN").props.value).toBe("");
    expect(screen.getByLabelText("Account holder name").props.value).toBe("");
    expect(screen.queryByText(/1000123456789/)).toBeNull();
  });

  it("sends a mobile money wallet without bank fields", async () => {
    await openForm();
    await fireEvent.press(screen.getByText("Mobile money"));
    await fireEvent.changeText(screen.getByLabelText("Account holder name"), "Sara T");
    await fireEvent.changeText(screen.getByLabelText("Mobile money number"), "+251 911 234 567");
    await fireEvent.press(screen.getByLabelText("Save payout details"));

    await waitFor(() => expect(registerCalls()).toHaveLength(1));
    expect(registerCalls()[0][1]).toEqual({
      destinationType: "MOBILE_MONEY", providerKey: "MANUAL_PAYOUT", currencyCode: "GBP",
      accountHolderName: "Sara T", mobileMoneyNumber: "+251911234567",
    });
  });

  it("explains a problem before sending, and keeps what was typed when the backend refuses", async () => {
    await openForm();
    await fireEvent.changeText(screen.getByLabelText("Account holder name"), "Sara Tesfaye");
    await fireEvent.changeText(screen.getByLabelText("Bank name"), "Commercial Bank");
    await fireEvent.changeText(screen.getByLabelText("Account number or IBAN"), "12");
    await fireEvent.press(screen.getByLabelText("Save payout details"));
    expect(lastAlert("Check the payout details")?.[1]).toMatch(/account number/);
    expect(registerCalls()).toHaveLength(0);

    await fireEvent.changeText(screen.getByLabelText("Account number or IBAN"), "1000123456789");
    mockClient.post.mockRejectedValueOnce(ApiError.fromHttpResponse(409, { code: "PAYOUT_ACCOUNT_LIMIT_REACHED", message: "x" }));
    await fireEvent.press(screen.getByLabelText("Save payout details"));
    await waitFor(() => expect(lastAlert("Payouts")?.[1]).toMatch(/too many open payout accounts/));
    expect(screen.getByLabelText("Account number or IBAN").props.value).toBe("1000123456789");
  });

  it("shows a verified account as verified", async () => {
    settings = SETTINGS([{ ...ACCOUNT, verificationStatus: "VERIFIED", eligibleForPayout: true, ineligibleReason: null, isDefault: true }]);
    wire();
    await mount(<SellerManageScreen />);
    const label = await screen.findByText(/Commercial Bank \*\*\*\*6789/);
    expect(label).toBeTruthy();
    expect(screen.getByText("Verified")).toBeTruthy();
    expect(screen.queryByText(/We're checking these details/)).toBeNull();
    expect(within(screen.getByText("Default payout account").parent!.parent!).queryByText("Waiting for verification")).toBeNull();
  });
});
