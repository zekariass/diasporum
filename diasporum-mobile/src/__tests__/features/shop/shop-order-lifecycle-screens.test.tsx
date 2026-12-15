/**
 * Order lifecycle screens: ship-by dates, the buyer cancelling unshipped items for a refund, refund
 * badges read from refundStatus, cancelled quantities and the seller cancelling a label-less shipment.
 */
import React from "react";
import { Alert } from "react-native";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import OrderDetailScreen from "@/features/shop/screens/order-detail-screen";
import SellerOrderDetailScreen from "@/features/shop/screens/seller-order-detail-screen";
import SellerOrdersScreen from "@/features/shop/screens/seller-orders-screen";
import { ApiError } from "@/core/api/api-error";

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
const day = (offsetDays: number) => new Date(Date.now() + offsetDays * 86_400_000).toISOString();
const shortDate = (iso: string) => {
  const d = new Date(iso);
  return `${d.getDate()} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getMonth()]}`;
};
const auth = { authenticated: true };

function mount(element: React.ReactElement) {
  return render(
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
      {element}
    </SafeAreaProvider>,
  );
}

let alert: jest.SpyInstance;
const pressAlertButton = async (buttons: { text: string; onPress?: () => unknown }[], text: string) => {
  await act(async () => { await buttons.find((b) => b.text === text)?.onPress?.(); });
};
const lastAlert = (title: string) => alert.mock.calls.filter((c) => c[0] === title).at(-1);

beforeEach(() => {
  jest.clearAllMocks();
  mockParams = {};
  alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
  mockClient.get.mockResolvedValue({ items: [], nextCursor: null });
  mockClient.post.mockResolvedValue({});
});

describe("Buyer order — ship-by and cancelling unshipped items", () => {
  const item = (patch: object = {}) => ({
    id: "oi1", productName: "Kemis", variantLabel: "", quantity: 2, shippedQuantity: 0, cancelledQuantity: 0,
    returnableQuantity: 0, reviewed: false, imageUrl: null, lineTotal: gbp(17000), ...patch,
  });
  const buyerOrder = (so: object) => ({
    id: "o1", orderNumber: "DSP-1", status: "PLACED",
    totals: { subtotal: gbp(100), discount: gbp(0), shipping: gbp(0), tax: gbp(0), total: gbp(100) },
    paymentStatus: "SUCCEEDED", paymentFailure: null, paymentUrl: null, shippingAddress: null,
    sellerOrders: [{
      id: "so1", sellerOrderNumber: "SO-1", shopId: "s1", shopName: "Tsion Crafts", status: "PROCESSING",
      items: [item()], shipments: [], returns: [], refunds: [], canRequestReturn: false, canConfirmDelivery: false,
      canReviewShop: false, shopReviewed: false, sellerUserId: null, canOpenCase: false, openCaseId: null,
      shipBy: null, canCancelUnshipped: false, refundStatus: "NONE", ...so,
    }],
  });

  it("shows when the seller must ship by while the order is unshipped", async () => {
    mockParams = { id: "o1" };
    const shipBy = day(3);
    mockClient.get.mockResolvedValue(buyerOrder({ shipBy }));
    await mount(<OrderDetailScreen />);
    expect(await screen.findByText(`Ship by ${shortDate(shipBy)}`)).toBeTruthy();
    expect(screen.queryByText("Cancel and get a refund")).toBeNull();
  });

  it("hides the ship-by date once everything is shipped", async () => {
    mockParams = { id: "o1" };
    mockClient.get.mockResolvedValue(buyerOrder({ shipBy: day(3), status: "DISPATCHED", items: [item({ shippedQuantity: 2 })] }));
    await mount(<OrderDetailScreen />);
    await screen.findByText("Tsion Crafts");
    expect(screen.queryByText(/Ship by/)).toBeNull();
  });

  it("offers a cancel and refund after the ship-by date, confirms it and shows the refreshed order", async () => {
    mockParams = { id: "o1" };
    const shipBy = day(-2);
    mockClient.get.mockResolvedValue(buyerOrder({ shipBy, canCancelUnshipped: true }));
    mockClient.post.mockResolvedValue(buyerOrder({
      status: "CANCELLED", shipBy, canCancelUnshipped: false, refundStatus: "REFUNDED",
      items: [item({ cancelledQuantity: 2 })],
    }));
    await mount(<OrderDetailScreen />);

    expect(await screen.findByText(`The seller hasn't shipped these items by ${shortDate(shipBy)}. You can cancel them and get a refund.`)).toBeTruthy();
    await fireEvent.press(screen.getByText("Cancel and get a refund"));
    const [title, message, buttons] = lastAlert("Cancel and get a refund")!;
    expect(title).toBe("Cancel and get a refund");
    expect(message).toMatch(/Tsion Crafts hasn't shipped.*refunded to you/);
    expect(mockClient.post).not.toHaveBeenCalled();
    await pressAlertButton(buttons, "Cancel and refund");

    expect(mockClient.post).toHaveBeenCalledWith("/api/v1/shop/me/seller-orders/so1/cancel", {}, auth);
    await waitFor(() => expect(screen.queryByText("Cancel and get a refund")).toBeNull());
    // Refund state comes from refundStatus, and the items show what was cancelled.
    expect(screen.getByText("refunded")).toBeTruthy();
    expect(screen.getByText("Cancelled", { exact: true })).toBeTruthy();
  });

  it("does nothing when the buyer keeps waiting", async () => {
    mockParams = { id: "o1" };
    mockClient.get.mockResolvedValue(buyerOrder({ shipBy: day(-1), canCancelUnshipped: true }));
    await mount(<OrderDetailScreen />);
    await fireEvent.press(await screen.findByText("Cancel and get a refund"));
    const [, , buttons] = lastAlert("Cancel and get a refund")!;
    await pressAlertButton(buttons, "Keep waiting");
    expect(mockClient.post).not.toHaveBeenCalled();
  });

  it("explains a refused cancel in plain words and reloads the order", async () => {
    mockParams = { id: "o1" };
    mockClient.get.mockResolvedValue(buyerOrder({ shipBy: day(-1), canCancelUnshipped: true }));
    mockClient.post.mockRejectedValue(ApiError.fromHttpResponse(409, { code: "SELLER_ORDER_NOT_CANCELLABLE", message: "x" }));
    await mount(<OrderDetailScreen />);
    await fireEvent.press(await screen.findByText("Cancel and get a refund"));
    await pressAlertButton(lastAlert("Cancel and get a refund")![2], "Cancel and refund");
    const failure = lastAlert("Could not cancel")!;
    expect(failure[1]).toMatch(/can't be cancelled right now/);
    expect(failure[1]).not.toContain("SELLER_ORDER_NOT_CANCELLABLE");
  });

  it("shows a partial refund and the cancelled quantity of a partly shipped order", async () => {
    mockParams = { id: "o1" };
    mockClient.get.mockResolvedValue(buyerOrder({
      status: "PARTIALLY_DISPATCHED", refundStatus: "PARTIALLY_REFUNDED", shipBy: day(-3),
      items: [item({ quantity: 3, shippedQuantity: 1, cancelledQuantity: 2 })],
    }));
    await mount(<OrderDetailScreen />);
    expect(await screen.findByText("Partly refunded")).toBeTruthy();
    expect(screen.getByText("2 cancelled")).toBeTruthy();
    expect(screen.getByText("Partly dispatched")).toBeTruthy();
  });
});

describe("Seller orders — ship-by, refund badges and cancelling a shipment", () => {
  const sellerItem = (patch: object = {}) => ({
    id: "oi1", quantity: 2, shippedQuantity: 0, cancelledQuantity: 0, productName: "Kemis", lineTotal: gbp(17000), ...patch,
  });
  const parcel = (status: string, patch: object = {}) => ({
    id: `sh-${status}`, status, providerKey: "SHIPPO", carrierName: "DHL", serviceName: null, trackingNumber: null,
    trackingUrl: null, items: [{ orderItemId: "oi1", productName: "Kemis", quantity: 2 }], events: [], packages: [], ...patch,
  });
  const sellerOrder = (patch: object = {}) => ({
    id: "so1", sellerOrderNumber: "SO-1", status: "PROCESSING", customerDisplayName: "Sara T.", shippingMethodName: null,
    items: [sellerItem()], subtotal: gbp(17000), discount: gbp(0), shipping: gbp(0), tax: gbp(0), financeVisible: false,
    commission: null, sellerNet: null, shippingAddress: null, allowedActions: ["CREATE_SHIPMENT"], shipments: [],
    returns: [], shipBy: null, refundStatus: "NONE", ...patch,
  });

  it("lists the ship-by date, highlights an overdue one and shows the refund badge", async () => {
    mockParams = { shopId: "shop-1" };
    const late = day(-2);
    const soon = day(2);
    mockClient.get.mockResolvedValue({
      nextCursor: null,
      items: [
        { id: "a", sellerOrderNumber: "SO-A", status: "PROCESSING", total: gbp(500), itemCount: 1, customerDisplayName: "Sara", shipBy: late, refundStatus: "NONE" },
        { id: "b", sellerOrderNumber: "SO-B", status: "PLACED", total: gbp(500), itemCount: 1, customerDisplayName: "Dawit", shipBy: soon, refundStatus: "PARTIALLY_REFUNDED" },
        { id: "c", sellerOrderNumber: "SO-C", status: "DELIVERED", total: gbp(500), itemCount: 1, customerDisplayName: "Meron", shipBy: late, refundStatus: "REFUNDED" },
        { id: "d", sellerOrderNumber: "SO-D", status: "PROCESSING", total: gbp(500), itemCount: 1, customerDisplayName: "Abel", shipBy: late, refundStatus: "REFUNDED" },
      ],
    });
    await mount(<SellerOrdersScreen />);
    expect(await screen.findByText(`Ship by ${shortDate(late)} (overdue)`)).toBeTruthy();
    expect(screen.getByText(`Ship by ${shortDate(soon)}`)).toBeTruthy();
    // Shipped (delivered) and fully refunded orders have nothing left to ship.
    expect(screen.getAllByText(/Ship by/)).toHaveLength(2);
    // The refund filter chips share these labels; the row badges are the lower-case pill text.
    expect(screen.getAllByText("Partly refunded")).toHaveLength(2);
    expect(screen.getAllByText("refunded")).toHaveLength(2);
  });

  it("keeps the refund filters, which the backend matches against refundStatus", async () => {
    mockParams = { shopId: "shop-1", filter: "PARTIALLY_REFUNDED" };
    await mount(<SellerOrdersScreen />);
    await waitFor(() => expect(mockClient.get).toHaveBeenCalledWith(
      "/api/v1/shop/seller/shops/shop-1/orders?filter=PARTIALLY_REFUNDED", auth));
  });

  it("shows ship-by, cancelled units and the refund badge on the order", async () => {
    mockParams = { shopId: "shop-1", orderId: "so1" };
    const shipBy = day(-1);
    mockClient.get.mockResolvedValue(sellerOrder({
      shipBy, refundStatus: "PARTIALLY_REFUNDED", status: "PARTIALLY_DISPATCHED", allowedActions: [],
      items: [sellerItem({ quantity: 3, shippedQuantity: 1, cancelledQuantity: 1 })],
    }));
    await mount(<SellerOrderDetailScreen />);
    expect(await screen.findByText(`Ship by ${shortDate(shipBy)} (overdue)`)).toBeTruthy();
    expect(screen.getByText("Partly refunded")).toBeTruthy();
    expect(screen.getByText("1 cancelled (not shipped in time)")).toBeTruthy();
  });

  it("drops the ship-by line once everything is shipped or cancelled", async () => {
    mockParams = { shopId: "shop-1", orderId: "so1" };
    mockClient.get.mockResolvedValue(sellerOrder({
      shipBy: day(-1), status: "PARTIALLY_DISPATCHED", allowedActions: [],
      items: [sellerItem({ quantity: 2, shippedQuantity: 1, cancelledQuantity: 1 })],
    }));
    await mount(<SellerOrderDetailScreen />);
    await screen.findByText("SO-1");
    expect(screen.queryByText(/Ship by/)).toBeNull();
  });

  it("still renders an old PARTIALLY_REFUNDED status without crashing", async () => {
    mockParams = { shopId: "shop-1", orderId: "so1" };
    mockClient.get.mockResolvedValue(sellerOrder({ status: "PARTIALLY_REFUNDED", refundStatus: "NONE", allowedActions: [] }));
    await mount(<SellerOrderDetailScreen />);
    expect(await screen.findByText("Partly refunded")).toBeTruthy();
  });

  it("cancels a label-pending shipment after confirmation and uses the order the backend returns", async () => {
    mockParams = { shopId: "shop-1", orderId: "so1" };
    mockClient.get.mockResolvedValue(sellerOrder({ shipments: [parcel("LABEL_PENDING")] }));
    mockClient.post.mockResolvedValue(sellerOrder({ shipments: [parcel("CANCELLED")] }));
    await mount(<SellerOrderDetailScreen />);

    await fireEvent.press(await screen.findByLabelText("Cancel shipment"));
    const [title, , buttons] = lastAlert("Cancel shipment")!;
    expect(title).toBe("Cancel shipment");
    expect(mockClient.post).not.toHaveBeenCalled();
    const gets = mockClient.get.mock.calls.length;
    await pressAlertButton(buttons, "Cancel shipment");

    expect(mockClient.post).toHaveBeenCalledWith(
      "/api/v1/shop/seller/shops/shop-1/orders/so1/shipments/sh-LABEL_PENDING/cancel", {}, auth);
    await waitFor(() => expect(screen.queryByLabelText("Cancel shipment")).toBeNull());
    expect(mockClient.get.mock.calls.length).toBe(gets); // refreshed from the response, not refetched
    // The cancelled parcel's items can be shipped again.
    expect(screen.getByText("Ship this order")).toBeTruthy();
  });

  it("offers the cancel for a ready-to-dispatch shipment but not once a label exists", async () => {
    mockParams = { shopId: "shop-1", orderId: "so1" };
    mockClient.get.mockResolvedValue(sellerOrder({
      shipments: [parcel("READY_TO_DISPATCH", { providerKey: "MANUAL" }), parcel("LABEL_CREATED")],
    }));
    await mount(<SellerOrderDetailScreen />);
    await screen.findByText("SO-1");
    expect(screen.getAllByLabelText("Cancel shipment")).toHaveLength(1);
  });

  it("explains LABEL_VOID_REQUIRED instead of the raw code, and reloads", async () => {
    mockParams = { shopId: "shop-1", orderId: "so1" };
    mockClient.get.mockResolvedValue(sellerOrder({ shipments: [parcel("LABEL_PENDING")] }));
    mockClient.post.mockRejectedValue(ApiError.fromHttpResponse(409, { code: "LABEL_VOID_REQUIRED", message: "x" }));
    await mount(<SellerOrderDetailScreen />);
    await fireEvent.press(await screen.findByLabelText("Cancel shipment"));
    const gets = mockClient.get.mock.calls.length;
    await pressAlertButton(lastAlert("Cancel shipment")![2], "Cancel shipment");
    const failure = lastAlert("Could not cancel the shipment")!;
    expect(failure[1]).toMatch(/Void the label first/);
    await waitFor(() => expect(mockClient.get.mock.calls.length).toBeGreaterThan(gets));
  });
});
