/**
 * The seller's Earnings tab lists every payout (order, balance and bank / mobile money payouts) in
 * plain words, and order breakdowns show the tax Diasporum collected and pays.
 */
import React from "react";
import { fireEvent, render, screen } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import SellerManageScreen from "@/features/shop/screens/seller-manage-screen";
import SellerOrderDetailScreen from "@/features/shop/screens/seller-order-detail-screen";
import { resetChosenMarketForTests } from "@/features/shop/services/market-preference";

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), navigate: jest.fn(), canGoBack: jest.fn(() => true) };
const mockClient = { get: jest.fn(), post: jest.fn(), put: jest.fn(), patch: jest.fn(), delete: jest.fn() };
let mockParams: Record<string, string> = {};

jest.mock("@/global.css", () => ({}));
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
jest.mock("expo-crypto", () => ({ randomUUID: () => "key-1" }));
jest.mock("expo-web-browser", () => ({ openBrowserAsync: jest.fn(), WebBrowserPresentationStyle: { AUTOMATIC: "automatic" } }));
jest.mock("expo-linking", () => ({ openURL: jest.fn() }));
jest.mock("expo-image-picker", () => ({}));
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
    usePathname: () => "/shop/seller",
    useFocusEffect: (effect: () => void) => ReactActual.useEffect(effect, [effect]),
  };
});
jest.mock("@/core/session/session-provider", () => {
  const session = { me: { id: "me" }, activeCommunityId: "community-1", memberships: [], access: { communities: [] },
    profile: { currentCountryId: "et", displayName: "Sara T." } };
  return { useSession: () => ({ apiClient: mockClient, session }) };
});
jest.mock("@/features/shop/services/payment-session", () => ({ openOrderPayment: jest.fn() }));

const usd = (amountMinor: number) => ({ amountMinor, currencyCode: "USD", exponent: 2 });
const MARKET = { countryId: "et", countryName: "Ethiopia", iso2: "ET", flagEmoji: null, defaultCurrency: "USD",
  supportedCurrencies: ["USD"], marketStatus: "ACTIVE" };

function mount(element: React.ReactElement) {
  return render(
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
      {element}
    </SafeAreaProvider>,
  );
}

const payout = (over: Record<string, unknown>) => ({
  id: "p", kind: "ORDER_PAYOUT", status: "PAID", reason: null, amount: usd(4050), reversed: usd(0),
  sellerOrderId: null, sellerOrderNumber: null, breakdown: null, destinationLabel: null,
  createdAt: "2026-12-01T10:00:00Z", paidAt: null, updatedAt: null, ...over,
});

const HISTORY = [
  payout({ id: "order", sellerOrderId: "so1", sellerOrderNumber: "SO-1001", paidAt: "2026-12-02T10:00:00Z",
    breakdown: { orderTotal: usd(4950), commission: usd(450), platformTaxMinor: 450, sellerNet: usd(4050),
      deductions: usd(0) } }),
  payout({ id: "sweep", kind: "BALANCE_PAYOUT", status: "PENDING", amount: usd(700) }),
  payout({ id: "awaiting", kind: "MANUAL_PAYOUT", status: "AWAITING_MANUAL_PAYMENT", amount: usd(3500),
    destinationLabel: "Dashen Bank ****6789" }),
  payout({ id: "failed", kind: "MANUAL_PAYOUT", status: "FAILED", reason: "MANUAL_PAYOUT_FAILED", amount: usd(1200),
    sellerOrderId: "so2", sellerOrderNumber: "SO-1002" }),
  payout({ id: "blocked", status: "BLOCKED", reason: "SELLER_NOT_ACTIVE", amount: usd(900), sellerOrderId: "so3",
    sellerOrderNumber: "SO-1003" }),
];

let history: unknown[] | undefined = HISTORY;

beforeEach(() => {
  jest.clearAllMocks();
  resetChosenMarketForTests();
  history = HISTORY;
  mockClient.get.mockImplementation((url: string) => {
    if (url === "/api/v1/shop/seller/shops/shop-1/earnings") {
      return Promise.resolve({ shopId: "shop-1", sellerId: "se1", totals: [], transfers: [], payouts: [],
        paymentAccount: null, balances: [], blockedPayouts: [], ...(history ? { payoutHistory: history } : {}) });
    }
    if (url === "/api/v1/shop/seller/shops/shop-1/payment-account") return Promise.reject(new Error("none"));
    if (url === "/api/v1/shop/seller/shops/shop-1/payout-settings") {
      return Promise.resolve({ availableMethods: [], accounts: [], sellerInitiatedPayouts: false, holdDays: 7 });
    }
    if (url === "/api/v1/shop/seller/shops/shop-1") return Promise.resolve({ shop: { primaryMarketCountryId: "et" }, capabilities: ["SHOP_ADMIN"] });
    if (url === "/api/v1/shop/markets") return Promise.resolve([MARKET]);
    return Promise.resolve({});
  });
});

describe("Seller earnings: payouts", () => {
  it("lists every kind of payout with a friendly status and no codes", async () => {
    mockParams = { shopId: "shop-1", tab: "earnings" };
    await mount(<SellerManageScreen />);

    expect(await screen.findByText("Order payout · SO-1001")).toBeTruthy();
    expect(screen.getByText("Paid")).toBeTruthy();
    expect(screen.getByText("Balance payout")).toBeTruthy();
    expect(screen.getByText("Scheduled")).toBeTruthy();
    expect(screen.getByText("Bank or mobile money payout")).toBeTruthy();
    expect(screen.getByText("Being sent by our team")).toBeTruthy();
    expect(screen.getByText(/Our finance team will send this payout to Dashen Bank \*\*\*\*6789/)).toBeTruthy();
    expect(screen.getByText("Bank or mobile money payout · SO-1002")).toBeTruthy();
    expect(screen.getByText("Didn't go through")).toBeTruthy();
    expect(screen.getByText(/couldn't pay this into your payout account/)).toBeTruthy();
    expect(screen.getByText("Order payout · SO-1003")).toBeTruthy();
    expect(screen.getByText("On hold")).toBeTruthy();
    expect(screen.getByText("Payouts are paused while your seller account is under review.")).toBeTruthy();
    expect(screen.queryByText(/AWAITING_MANUAL_PAYMENT|MANUAL_PAYOUT|SELLER_NOT_ACTIVE|BALANCE_PAYOUT/)).toBeNull();
  });

  it("breaks an order payout down, including the tax Diasporum collected and pays", async () => {
    mockParams = { shopId: "shop-1", tab: "earnings" };
    await mount(<SellerManageScreen />);
    expect(screen.queryByText("Tax collected and paid by Diasporum")).toBeNull();
    await fireEvent.press(await screen.findByLabelText("Show breakdown"));
    expect(screen.getByText("Tax collected and paid by Diasporum")).toBeTruthy();
    expect(screen.getByText("Order total")).toBeTruthy();
    expect(screen.getByText("Commission")).toBeTruthy();
    expect(screen.getByText("This payout")).toBeTruthy();
    expect(screen.getAllByText(/^−\D*4\.50$/)).toHaveLength(2); // commission and the platform's tax
  });

  it("says there are no payouts yet, also when an older backend sends no history", async () => {
    history = undefined;
    mockParams = { shopId: "shop-1", tab: "earnings" };
    await mount(<SellerManageScreen />);
    expect(await screen.findByText(/No payouts yet/)).toBeTruthy();
  });
});

describe("Seller order breakdown", () => {
  const order = (platformTaxMinor: number) => ({
    id: "so1", orderId: "o1", sellerOrderNumber: "SO-1001", status: "DELIVERED", customerDisplayName: "Sara T.",
    shippingMethodName: null, customerUserId: "u1",
    items: [{ id: "oi1", quantity: 1, shippedQuantity: 1, cancelledQuantity: 0, productName: "Kemis", lineTotal: usd(4000) }],
    subtotal: usd(4000), discount: usd(0), shipping: usd(500), tax: usd(450), financeVisible: true,
    commission: usd(450), sellerNet: usd(platformTaxMinor > 0 ? 4050 : 4500), shippingAddress: null,
    allowedActions: [], shipments: [], returns: [], createdAt: "2026-12-01T10:00:00Z", shipBy: null,
    refundStatus: "NONE", platformTaxMinor,
  });

  it("shows the tax Diasporum collected and pays when it is the liable party", async () => {
    mockParams = { shopId: "shop-1", orderId: "so1" };
    mockClient.get.mockResolvedValue(order(450));
    await mount(<SellerOrderDetailScreen />);
    expect(await screen.findByText("Tax collected and paid by Diasporum")).toBeTruthy();
    expect(screen.getAllByText(/^−\D*4\.50$/)).toHaveLength(2);
  });

  it("shows no such line when the seller owes the tax", async () => {
    mockParams = { shopId: "shop-1", orderId: "so1" };
    mockClient.get.mockResolvedValue(order(0));
    await mount(<SellerOrderDetailScreen />);
    expect(await screen.findByText("Your net")).toBeTruthy();
    expect(screen.queryByText("Tax collected and paid by Diasporum")).toBeNull();
  });
});
