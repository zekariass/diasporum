/**
 * EventSalesScreen: overview totals, approving / rejecting a buyer refund
 * request, refunding an order with a required reason, requesting a payout,
 * and the not-yet-ticketed state.
 */
import React from "react";
import { Alert } from "react-native";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import EventSalesScreen from "@/features/events/screens/event-sales-screen";

jest.setTimeout(20000);

const mockClient = { get: jest.fn(), post: jest.fn(), put: jest.fn(), patch: jest.fn(), delete: jest.fn() };
const mockRouter = { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true };

jest.mock("@/global.css", () => ({}));
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
jest.mock("expo-status-bar", () => ({ StatusBar: () => null }));
jest.mock("expo-crypto", () => ({ randomUUID: () => "payout-key-1" }));
jest.mock("expo-router", () => ({
  // Runs like a mount/dep-change effect — enough for "refresh on focus".
  useFocusEffect: (cb: () => void) => jest.requireActual("react").useEffect(cb, [cb]),
  useRouter: () => mockRouter,
  useLocalSearchParams: () => ({ id: "e1" }),
  get router() {
    return mockRouter;
  },
}));
jest.mock("@/core/session/session-provider", () => ({
  useSession: () => ({ apiClient: mockClient, session: { me: { id: "me" } } }),
}));

const detail = {
  event: { id: "e1", title: "Leeds Habesha Night", status: "PUBLISHED", cancelledAt: null, businessAccountId: null },
  canManage: true,
};

const summary = (over: Record<string, unknown> = {}) => ({
  eventId: "e1",
  currencyCode: "GBP",
  ordersPaid: 2,
  ticketsSold: 3,
  ticketsCheckedIn: 0,
  ticketsRefunded: 0,
  ledgerByEntryType: { TICKET_SALE: { credit: 45, debit: 0 } },
  payout: {
    ledgerBalance: 45,
    pendingPayouts: 0,
    availableBalance: 45,
    minPayoutAmount: 10,
    payoutDelayDays: 7,
    eligibleAt: "2026-01-01T00:00:00Z",
    feeConfigured: true,
    eligible: true,
    blockedReason: null,
  },
  ...over,
});

const order = {
  id: "o1",
  eventId: "e1",
  orderNumber: "DT-1001",
  status: "PAID",
  currencyCode: "GBP",
  subtotalAmount: 30,
  discountAmount: 0,
  platformFeeAmount: 0,
  totalAmount: 30,
  feePaidBy: "ORGANISER_ABSORBS",
  quantity: 2,
  ticketTypeId: "t1",
  paymentProvider: "STRIPE",
  createdAt: "2026-05-01T10:00:00Z",
  paidAt: "2026-05-01T10:01:00Z",
  expiresAt: null,
  clientSecret: null,
  tickets: null,
};

const refund = (over: Record<string, unknown> = {}) => ({
  id: "r1",
  orderId: "o1",
  issuedTicketId: "it1",
  refundAmount: 15,
  platformFeeRefund: 0,
  currencyCode: "GBP",
  refundType: "BUYER_REQUESTED",
  status: "PENDING",
  reason: "Can't make it",
  providerRefundId: null,
  requestedBy: "u2",
  approvedBy: null,
  createdAt: "2026-05-02T10:00:00Z",
  approvedAt: null,
  processedAt: null,
  ...over,
});

const account = {
  id: "acc1",
  businessAccountId: null,
  payoutMethod: "BANK_TRANSFER",
  currencyCode: "GBP",
  accountHolderName: "Me",
  bankName: "Monzo",
  iban: null,
  accountNumber: "****1234",
  mobileMoneyProvider: null,
  mobileMoneyPhone: null,
  verificationStatus: "VERIFIED",
  isDefault: true,
};

// Mutable so a reload after an action sees what the server would return.
let mockRefunds: unknown[] = [];
let mockPayouts: unknown[] = [];
let mockTypes: unknown[] = [];
let mockDetail: unknown = detail;
let mockBreakdown: unknown = null;

function routeGets({ s = summary(), refunds = [refund()] as unknown[], types = [] as unknown[], ev = detail as unknown } = {}) {
  mockRefunds = refunds;
  mockPayouts = [];
  mockTypes = types;
  mockDetail = ev;
  mockBreakdown = null;
  mockClient.get.mockImplementation((path: string) => {
    if (path === "/api/v1/events/e1") return Promise.resolve(mockDetail);
    if (path === "/api/v1/events/e1/ticketing/sales-breakdown" && mockBreakdown) return Promise.resolve(mockBreakdown);
    if (path === "/api/v1/events/e1/ticketing/ticket-types") return Promise.resolve({ items: mockTypes });
    if (path === "/api/v1/events/e1/ticketing/summary") return Promise.resolve(s);
    if (path.startsWith("/api/v1/events/e1/ticketing/orders")) return Promise.resolve({ items: [order], nextCursor: null });
    if (path.startsWith("/api/v1/events/e1/ticketing/refunds")) return Promise.resolve({ items: mockRefunds });
    if (path === "/api/v1/events/e1/ticketing/payouts") return Promise.resolve({ items: mockPayouts });
    if (path.startsWith("/api/v1/me/payout-accounts")) return Promise.resolve({ items: [account] });
    return Promise.reject(new Error("unexpected " + path));
  });
}

async function mount() {
  return render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 0, left: 0, right: 0, bottom: 0 },
      }}
    >
      <EventSalesScreen />
    </SafeAreaProvider>,
  );
}

beforeEach(() => jest.clearAllMocks());

describe("EventSalesScreen", () => {
  it("shows totals and flags refund requests awaiting a decision", async () => {
    routeGets();
    await mount();
    expect(await screen.findByText("Tickets sold")).toBeTruthy();
    expect(screen.getByText("3")).toBeTruthy();
    expect(screen.getByText(/1 refund request needs your decision/)).toBeTruthy();
    expect(screen.getByLabelText("Refunds, 1 awaiting decision")).toBeTruthy();
  });

  it("approves and rejects buyer refund requests", async () => {
    routeGets({ refunds: [refund(), refund({ id: "r2", createdAt: "2026-05-03T10:00:00Z" })] });
    mockClient.post.mockImplementation((path: string) => {
      const next = path.endsWith("/approve")
        ? refund({ status: "APPROVED" })
        : refund({ id: "r2", createdAt: "2026-05-03T10:00:00Z", status: "REJECTED" });
      mockRefunds = mockRefunds.map((r) => ((r as { id: string }).id === next.id ? next : r));
      return Promise.resolve(next);
    });
    await mount();
    await fireEvent.press(await screen.findByRole("tab", { name: "Refunds, 2 awaiting decision" }));
    expect(screen.getAllByText("“Can't make it”")).toHaveLength(2);
    expect(screen.getAllByText(/DT-1001/).length).toBeGreaterThan(0);

    await fireEvent.press(screen.getAllByLabelText("Approve refund")[0]);
    expect(mockClient.post).toHaveBeenCalledWith("/api/v1/ticket-refunds/r1/approve", {}, { authenticated: true });
    expect(await screen.findByText("Approved")).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("Reject refund"));
    await fireEvent.changeText(screen.getByLabelText("Note to the buyer (optional)"), "Too close to the event");
    await fireEvent.press(screen.getAllByLabelText("Reject refund").at(-1)!);
    await waitFor(() =>
      expect(mockClient.post).toHaveBeenCalledWith(
        "/api/v1/ticket-refunds/r2/reject",
        { note: "Too close to the event" },
        { authenticated: true },
      ),
    );
  });

  it("refunds an order only with a reason", async () => {
    routeGets({ refunds: [] });
    mockClient.post.mockResolvedValue({ items: [refund({ refundType: "ORGANISER_INITIATED", status: "PROCESSED" })] });
    await mount();
    await fireEvent.press(await screen.findByRole("tab", { name: "Orders" }));
    expect(screen.getByText("DT-1001")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Refund order DT-1001"));
    await fireEvent.press(screen.getAllByLabelText("Refund order").at(-1)!);
    expect(screen.getByText("Please add a reason.")).toBeTruthy();
    expect(mockClient.post).not.toHaveBeenCalled();
    await fireEvent.changeText(screen.getByLabelText("Reason (shown to the buyer)"), "Venue changed");
    await fireEvent.press(screen.getAllByLabelText("Refund order").at(-1)!);
    await waitFor(() =>
      expect(mockClient.post).toHaveBeenCalledWith(
        "/api/v1/events/e1/ticketing/refunds",
        { orderId: "o1", refundType: "ORGANISER_INITIATED", reason: "Venue changed" },
        { authenticated: true },
      ),
    );
  });

  it("requests a payout to the default account", async () => {
    routeGets({ refunds: [] });
    mockClient.post.mockImplementation(async () => {
      mockPayouts = [payoutView];
      return payoutView;
    });
    const payoutView = {
      id: "po1", eventId: "e1", payoutAccountId: "acc1", periodStart: "2026-05-01T00:00:00Z",
      periodEnd: "2026-06-01T00:00:00Z", grossRevenue: 45, totalPlatformFees: 0, totalRefundsDeducted: 0,
      netPayoutAmount: 45, currencyCode: "GBP", ticketsSoldCount: 3, ticketsRefundedCount: 0,
      status: "PENDING", transferReference: null, failureReason: null, createdAt: "2026-06-01T00:00:00Z",
      completedAt: null,
    };
    const confirm = jest
      .spyOn(Alert, "alert")
      .mockImplementation((_t, _m, buttons) => buttons?.find((b) => b.text === "Request payout")?.onPress?.());
    await mount();
    await fireEvent.press(await screen.findByRole("tab", { name: "Payouts" }));
    expect(screen.getByText(/To Monzo · \*\*\*\*1234/)).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Request payout"));
    await waitFor(() =>
      expect(mockClient.post).toHaveBeenCalledWith(
        "/api/v1/organiser-payouts",
        { eventId: "e1", payoutAccountId: "acc1", idempotencyKey: "payout-key-1" },
        { authenticated: true },
      ),
    );
    expect(await screen.findByText("Requested")).toBeTruthy();
    confirm.mockRestore();
  });

  it("points to ticket setup when the event isn't ticketed", async () => {
    routeGets({ s: summary({ currencyCode: null }) });
    await mount();
    expect(await screen.findByText("No ticket sales yet")).toBeTruthy();
    await fireEvent.press(screen.getByText("Set up tickets"));
    expect(mockRouter.push).toHaveBeenCalledWith("/(app)/events/ticketing/e1");
  });

  it("breaks sales down by ticket type", async () => {
    routeGets({
      types: [
        { id: "t1", eventId: "e1", name: "Early bird", priceAmount: 10, currencyCode: "GBP", quantityTotal: 50, quantitySold: 30, quantityReserved: 0, quantityAvailable: 20, maxPerOrder: 5, active: true },
        { id: "t2", eventId: "e1", name: "VIP", priceAmount: 0, currencyCode: "GBP", quantityTotal: 10, quantitySold: 0, quantityReserved: 0, quantityAvailable: 10, maxPerOrder: 2, active: false },
      ],
    });
    await mount();
    expect(await screen.findByText("By ticket type")).toBeTruthy();
    expect(screen.getByText("Early bird")).toBeTruthy();
    expect(screen.getByText("30 of 50 sold · 20 left")).toBeTruthy();
    expect(screen.getByText("0 of 10 sold · 10 left · paused")).toBeTruthy();
    expect(screen.getByText("Free")).toBeTruthy();
  });

  it("still shows the totals when the ticket types can't be loaded", async () => {
    routeGets();
    await mount();
    expect(await screen.findByText("Tickets sold")).toBeTruthy();
    expect(screen.queryByText("By ticket type")).toBeNull();
  });

  it("tells the organiser what to expect before the first sale", async () => {
    routeGets({ s: summary({ ordersPaid: 0, ticketsSold: 0 }), refunds: [] });
    await mount();
    expect(await screen.findByText(/No tickets sold yet/)).toBeTruthy();
  });

  it("explains that a cancelled event refunds paid tickets automatically and pauses payouts", async () => {
    routeGets({
      refunds: [],
      ev: { ...detail, event: { ...detail.event, cancelledAt: "2026-05-05T10:00:00Z" } },
      s: summary({ payout: { ...summary().payout, eligible: false, blockedReason: "PAYOUT_BLOCKED_EVENT_CANCELLED" } }),
    });
    await mount();
    expect(await screen.findByText(/refunded to buyers automatically/)).toBeTruthy();
    await fireEvent.press(screen.getByRole("tab", { name: "Payouts" }));
    expect(screen.getAllByText(/Payouts are paused for this event/).length).toBeGreaterThan(0);
    expect(screen.getByLabelText("Request payout").props.accessibilityState?.disabled).toBeTruthy();
  });

  it("explains an open dispute instead of a vague message", async () => {
    routeGets({
      refunds: [],
      s: summary({ payout: { ...summary().payout, eligible: false, blockedReason: "PAYOUT_BLOCKED_OPEN_DISPUTE" } }),
    });
    await mount();
    await fireEvent.press(await screen.findByRole("tab", { name: "Payouts" }));
    expect(screen.getAllByText(/open dispute/).length).toBeGreaterThan(0);
  });

  it("uses the per-type and per-day breakdown when the backend provides it", async () => {
    routeGets({ refunds: [] });
    mockBreakdown = {
      eventId: "e1",
      currencyCode: "GBP",
      timezone: "Europe/London",
      byType: [
        { ticketTypeId: "t1", name: "Early bird", priceAmount: 10, active: true, quantityTotal: 50, quantitySold: 30, quantityReserved: 0, quantityAvailable: 20, checkedIn: 12, refunded: 2, grossRevenue: 300, discountsGiven: 0 },
      ],
      byDay: [{ date: "2026-05-01", orders: 2, tickets: 5, grossRevenue: 50 }],
    };
    await mount();
    expect(await screen.findByText("By ticket type")).toBeTruthy();
    expect(screen.getByText("12 checked in · 2 refunded · £300.00 sales")).toBeTruthy();
    expect(screen.getByText("Sales by day")).toBeTruthy();
    expect(screen.getByText("5 tickets · £50.00")).toBeTruthy();
  });
});
