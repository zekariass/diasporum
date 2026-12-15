/**
 * Untracked delivery and failed parcels: a seller-reported delivery leaves the order DISPATCHED
 * (the seller waits, the buyer confirms), and failed/lost/returned parcels can be shipped again.
 */
import React from "react";
import { Alert } from "react-native";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import OrderDetailScreen from "@/features/shop/screens/order-detail-screen";
import SellerOrderDetailScreen from "@/features/shop/screens/seller-order-detail-screen";
import { resetChosenMarketForTests } from "@/features/shop/services/market-preference";

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), navigate: jest.fn(), canGoBack: jest.fn(() => true) };
const mockClient = { get: jest.fn(), post: jest.fn(), put: jest.fn(), patch: jest.fn(), delete: jest.fn() };
let mockParams: Record<string, string> = {};

jest.mock("@/global.css", () => ({}));
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
jest.mock("expo-crypto", () => ({ randomUUID: () => "key-1" }));
jest.mock("expo-web-browser", () => ({}));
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
    usePathname: () => "/shop/browse",
    useFocusEffect: (effect: () => void) => ReactActual.useEffect(effect, [effect]),
  };
});
jest.mock("@/core/session/session-provider", () => {
  const session = { me: { id: "me" }, activeCommunityId: "community-1", memberships: [], access: { communities: [] },
    profile: { currentCountryId: "gb", displayName: "Sara T." } };
  return { useSession: () => ({ apiClient: mockClient, session }) };
});
jest.mock("@/features/shop/services/payment-session", () => ({ openOrderPayment: jest.fn() }));

const gbp = (amountMinor: number) => ({ amountMinor, currencyCode: "GBP", exponent: 2 });
const MARKET = { countryId: "gb", countryName: "United Kingdom", iso2: "GB", flagEmoji: null, defaultCurrency: "GBP",
  supportedCurrencies: ["GBP"], marketStatus: "ACTIVE" };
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

let alert: jest.SpyInstance;
/** Presses a button of the alert the screen raised, inside act so its state updates are flushed. */
const pressAlertButton = async (buttons: { text: string; onPress?: () => unknown }[], text: string) => {
  await act(async () => { await buttons.find((b) => b.text === text)?.onPress?.(); });
};
const lastAlert = (title: string) => alert.mock.calls.filter((c) => c[0] === title).at(-1);

beforeEach(() => {
  jest.clearAllMocks();
  resetChosenMarketForTests();
  mockParams = {};
  alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
  mockClient.get.mockImplementation((url: string) => {
    if (url === "/api/v1/shop/markets") return Promise.resolve([MARKET]);
    if (url.startsWith("/api/v1/shop/categories")) return Promise.resolve([]);
    if (url.startsWith("/api/v1/shop/products/p1/reviews")) return Promise.resolve({ items: [], nextCursor: null });
    if (url.startsWith("/api/v1/shop/products/p1?")) return Promise.resolve(PRODUCT);
    if (url.startsWith("/api/v1/shop/me/cart/count")) return Promise.resolve({ count: 0 });
    return Promise.resolve({ items: [], nextCursor: null });
  });
  mockClient.post.mockResolvedValue({});
});

describe("Untracked delivery and failed parcels", () => {
  const sellerOrder = (status: string, shipments: unknown[]) => ({
    id: "so1", sellerOrderNumber: "SO-1", status, customerDisplayName: "Sara T.", shippingMethodName: null,
    items: [{ id: "oi1", quantity: 2, shippedQuantity: 2, productName: "Kemis", lineTotal: gbp(17000) }],
    subtotal: gbp(17000), discount: gbp(0), shipping: gbp(0), tax: gbp(0), financeVisible: false, commission: null,
    sellerNet: null, shippingAddress: null,
    allowedActions: status === "PROCESSING" || status === "PARTIALLY_DISPATCHED" ? ["CREATE_SHIPMENT"] : [],
    shipments, returns: [],
  });
  const parcel = (status: string, providerKey = "MANUAL") => ({
    id: `sh-${status}`, status, providerKey, carrierName: "DHL", serviceName: null, trackingNumber: null,
    trackingUrl: null, items: [{ orderItemId: "oi1", productName: "Kemis", quantity: 2 }], events: [],
  });

  it("tells the seller the order waits for the buyer after a manual delivery report", async () => {
    mockParams = { shopId: "shop-1", orderId: "so1" };
    mockClient.get.mockResolvedValue(sellerOrder("DISPATCHED", [parcel("DELIVERED")]));
    await mount(<SellerOrderDetailScreen />);
    expect(await screen.findByText("Waiting for the buyer to confirm delivery")).toBeTruthy();
  });

  it("does not show the waiting note for a carrier-confirmed delivery", async () => {
    mockParams = { shopId: "shop-1", orderId: "so1" };
    mockClient.get.mockResolvedValue(sellerOrder("DELIVERED", [parcel("DELIVERED", "SHIPPO")]));
    await mount(<SellerOrderDetailScreen />);
    await screen.findByText("SO-1");
    expect(screen.queryByText("Waiting for the buyer to confirm delivery")).toBeNull();
  });

  it("labels a failed parcel and offers to ship its items again", async () => {
    mockParams = { shopId: "shop-1", orderId: "so1" };
    mockClient.get.mockResolvedValue(sellerOrder("PROCESSING", [parcel("FAILED")]));
    await mount(<SellerOrderDetailScreen />);
    expect(await screen.findByText("Delivery failed")).toBeTruthy();
    expect(screen.getByText("Delivery failed. These items can be shipped again.")).toBeTruthy();
    expect(screen.getByText("Ship the remaining items again")).toBeTruthy();
    expect(screen.getByLabelText("Mark shipped (manual)")).toBeTruthy();
  });

  it("shows lost and returned parcels as reshippable too", async () => {
    mockParams = { shopId: "shop-1", orderId: "so1" };
    mockClient.get.mockResolvedValue(sellerOrder("PROCESSING", [parcel("LOST")]));
    await mount(<SellerOrderDetailScreen />);
    expect(await screen.findByText("Lost in transit")).toBeTruthy();
    expect(screen.getByText("Ship the remaining items again")).toBeTruthy();
  });

  it("asks the buyer to confirm receipt once the seller reports delivery, and confirms via the backend", async () => {
    mockParams = { id: "o1" };
    const buyerOrder = (status: string) => ({
      id: "o1", orderNumber: "DSP-1", status: "FULFILLED", totals: { subtotal: gbp(100), discount: gbp(0), shipping: gbp(0), tax: gbp(0), total: gbp(100) },
      paymentStatus: "SUCCEEDED", paymentFailure: null, paymentUrl: null, shippingAddress: null,
      sellerOrders: [{
        id: "so1", sellerOrderNumber: "SO-1", shopId: "s1", shopName: "Tsion Crafts", status, items: [],
        shipments: [{ ...parcel("DELIVERED"), shipmentType: "EXTERNAL" }], returns: [], refunds: [],
        canRequestReturn: false, canConfirmDelivery: status === "DISPATCHED", canReviewShop: false, shopReviewed: false,
        sellerUserId: null, canOpenCase: false, openCaseId: null,
      }],
    });
    mockClient.get.mockResolvedValue(buyerOrder("DISPATCHED"));
    mockClient.post.mockResolvedValue(buyerOrder("DELIVERED"));
    await mount(<OrderDetailScreen />);

    expect(await screen.findByText("The seller says your order was delivered. Please confirm once you have received it.")).toBeTruthy();
    await fireEvent.press(screen.getByText("Confirm received"));
    const [, , buttons] = lastAlert("Confirm received")!;
    await pressAlertButton(buttons, "Confirm");
    await waitFor(() => expect(mockClient.post).toHaveBeenCalledWith(
      "/api/v1/shop/me/seller-orders/so1/confirm-delivery", {}, { authenticated: true }));
    await waitFor(() => expect(screen.queryByText("Confirm received")).toBeNull());
  });
});
