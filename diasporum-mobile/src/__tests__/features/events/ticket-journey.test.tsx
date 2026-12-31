/**
 * After the purchase: the order screen (pay on, cancel, refund and what to
 * expect from one) and the ticket wallet (past tickets, closed tickets, no
 * signal).
 */
import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { SafeAreaProvider } from "react-native-safe-area-context";

import TicketOrderDetailScreen from "@/features/events/screens/ticket-order-detail-screen";
import TicketWalletScreen from "@/features/events/screens/ticket-wallet-screen";
import { ApiError } from "@/core/api/api-error";
import { handedOffServerData } from "@/shared/payments/payment-page-handoff";
import { walletKey } from "@/features/events/utils/ticket-wallet-cache";
import type { IssuedTicket, TicketOrder } from "@/features/events/types/ticket-types";

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: jest.fn(() => true) };
const mockClient = { get: jest.fn(), post: jest.fn(), put: jest.fn(), patch: jest.fn(), delete: jest.fn() };
let mockParams: Record<string, string> = { id: "order-1" };

jest.mock("@/global.css", () => ({}));
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
jest.mock("react-native-qrcode-svg", () => {
  const { Text } = jest.requireActual<typeof import("react-native")>("react-native");
  const QrStub = ({ value }: { value: string }) => <Text>{`QR:${value}`}</Text>;
  return QrStub;
});
jest.mock("expo-router", () => ({
  useRouter: () => mockRouter,
  useLocalSearchParams: () => mockParams,
  get router() {
    return mockRouter;
  },
}));
jest.mock("@/core/session/session-provider", () => ({
  useSession: () => ({ apiClient: mockClient, session: { me: { id: "user-1" } } }),
}));
jest.mock("@/features/events/components/events-bottom-nav", () => ({ EventsBottomNav: () => null }));

const HOUR = 3600_000;
const iso = (h: number) => new Date(Date.now() + h * HOUR).toISOString();

function order(over: Partial<TicketOrder> = {}): TicketOrder {
  return {
    id: "order-1",
    eventId: "event-1",
    orderNumber: "TO-ABC123",
    status: "PAID",
    currencyCode: "EUR",
    subtotalAmount: 50,
    discountAmount: 0,
    platformFeeAmount: 3.5,
    totalAmount: 53.5,
    feePaidBy: "BUYER_PAYS",
    quantity: 2,
    ticketTypeId: "type-1",
    paymentProvider: "STRIPE",
    createdAt: iso(-5),
    paidAt: iso(-5),
    expiresAt: null,
    clientSecret: null,
    tickets: [],
    ...over,
  };
}

function ticket(over: Partial<IssuedTicket> = {}): IssuedTicket {
  return {
    id: "t-1",
    eventId: "event-1",
    eventTitle: "Coffee night",
    eventStartsAt: iso(72),
    ticketTypeId: "type-1",
    ticketTypeName: "General admission",
    ticketCode: "TK-AAA111",
    qrPayload: "payload-1",
    status: "VALID",
    checkedInAt: null,
    holderName: null,
    orderId: "order-1",
    ...over,
  };
}

function eventDetail(over: { cancelledAt?: string | null; refundPolicy?: string; refundUntil?: string | null } = {}) {
  return {
    event: {
      id: "event-1",
      title: "Coffee night",
      startsAt: iso(72),
      endsAt: null,
      timezone: "Europe/Berlin",
      locationName: "Community hall",
      cancelledAt: over.cancelledAt ?? null,
    },
    tickets: {
      priceFrom: 25,
      currencyCode: "EUR",
      fewLeft: false,
      refundPolicy: over.refundPolicy ?? "ORGANISER_DISCRETION",
      refundUntil: over.refundUntil ?? null,
    },
  };
}

function serveOrder(o: TicketOrder, ev: ReturnType<typeof eventDetail> | null = eventDetail()) {
  mockClient.get.mockImplementation((url: string) => {
    if (url === "/api/v1/ticket-orders/order-1") return Promise.resolve(o);
    if (url === "/api/v1/events/event-1") return ev ? Promise.resolve(ev) : Promise.reject(new Error("x"));
    return Promise.resolve({});
  });
}

function renderIn(ui: React.ReactElement) {
  return render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 0, left: 0, right: 0, bottom: 0 },
      }}
    >
      {ui}
    </SafeAreaProvider>,
  );
}

beforeEach(async () => {
  jest.clearAllMocks();
  mockParams = { id: "order-1" };
  await AsyncStorage.clear();
});

describe("Order screen", () => {
  it("takes an unpaid order back to payment through its hold", async () => {
    serveOrder(order({ status: "PAYMENT_PENDING", paidAt: null, expiresAt: iso(0.2), clientSecret: null }));
    mockClient.get.mockImplementation((url: string) => {
      if (url === "/api/v1/ticket-orders/order-1") {
        return Promise.resolve(order({ status: "PAYMENT_PENDING", paidAt: null, expiresAt: iso(0.2) }));
      }
      if (url === "/api/v1/events/event-1/tickets/resume") {
        return Promise.resolve({
          reservation: {
            id: "res-9", eventId: "event-1", ticketTypeId: "type-1", quantity: 2, status: "ACTIVE", expiresAt: iso(0.2),
          },
          orderId: "order-1",
        });
      }
      return Promise.resolve(eventDetail());
    });
    await renderIn(<TicketOrderDetailScreen />);

    await fireEvent.press(await screen.findByLabelText("Continue to payment"));

    await waitFor(() => expect(mockRouter.push).toHaveBeenCalled());
    // Ids only in the route; the server's hold goes to checkout in memory.
    expect(mockRouter.push.mock.calls.at(-1)?.[0]).toBe("/(app)/events/checkout/res-9?eventId=event-1&orderId=order-1");
    expect(handedOffServerData("ticketHold", "res-9")).toEqual(expect.objectContaining({ id: "res-9", quantity: 2 }));
  });

  it("says plainly when the hold behind an unpaid order is gone", async () => {
    serveOrder(order({ status: "PAYMENT_PENDING", paidAt: null, expiresAt: iso(0.2) }));
    const base = mockClient.get.getMockImplementation() as (u: string) => Promise<unknown>;
    mockClient.get.mockImplementation((url: string) =>
      url === "/api/v1/events/event-1/tickets/resume"
        ? Promise.resolve({ reservation: null, orderId: null })
        : base(url),
    );
    await renderIn(<TicketOrderDetailScreen />);

    await fireEvent.press(await screen.findByLabelText("Continue to payment"));
    expect(await screen.findByText(/can't be paid any more/)).toBeTruthy();
    expect(mockRouter.push).not.toHaveBeenCalled();
  });

  it("explains a cancelled event's refund and hides the request button", async () => {
    serveOrder(order({ tickets: [ticket()] }), eventDetail({ cancelledAt: iso(-1) }));
    await renderIn(<TicketOrderDetailScreen />);

    expect(await screen.findByText("This event was cancelled")).toBeTruthy();
    expect(screen.getByText(/processed automatically, fees included/)).toBeTruthy();
    expect(screen.queryByLabelText("Request a refund")).toBeNull();
  });

  it("hides the refund request when the event offers no refunds", async () => {
    serveOrder(order({ tickets: [ticket()] }), eventDetail({ refundPolicy: "NO_REFUNDS" }));
    await renderIn(<TicketOrderDetailScreen />);

    expect(await screen.findByText("This event doesn't offer refunds.")).toBeTruthy();
    expect(screen.queryByLabelText("Request a refund")).toBeNull();
  });

  it("sends a refund request with the reason and shows the friendly refusal", async () => {
    serveOrder(order({ tickets: [ticket()] }), eventDetail({ refundUntil: iso(24), refundPolicy: "REFUND_UNTIL_CUTOFF" }));
    mockClient.post.mockRejectedValueOnce(
      new ApiError({ code: "CONFLICT", httpStatus: 409, message: "REFUND_WINDOW_CLOSED", backendCode: "REFUND_WINDOW_CLOSED" }),
    );
    await renderIn(<TicketOrderDetailScreen />);

    await fireEvent.press(await screen.findByLabelText("Request a refund"));
    await fireEvent.press(screen.getByLabelText("Send request"));
    expect(await screen.findByText("Please tell the organiser why you're requesting a refund.")).toBeTruthy();

    await fireEvent.changeText(screen.getByLabelText("Refund reason"), "Can't make it");
    await fireEvent.press(screen.getByLabelText("Send request"));
    expect(await screen.findByText("The refund window for this event has closed.")).toBeTruthy();
    expect(mockClient.post).toHaveBeenCalledWith(
      "/api/v1/ticket-orders/order-1/refund-requests",
      { reason: "Can't make it" },
      { authenticated: true },
    );
  });

  it("follows the server when it says a refund can't be requested", async () => {
    serveOrder(order({ tickets: [ticket()], refundRequestable: false, nextAction: "VIEW_TICKETS" }));
    await renderIn(<TicketOrderDetailScreen />);

    expect(await screen.findByText("A refund can't be requested for this order right now.")).toBeTruthy();
    expect(screen.queryByLabelText("Request a refund")).toBeNull();
  });

  it("explains a requested refund", async () => {
    serveOrder(order({ status: "REFUND_REQUESTED", tickets: [ticket()] }));
    await renderIn(<TicketOrderDetailScreen />);
    expect(await screen.findByText(/Your refund request is with the organiser/)).toBeTruthy();
    expect(screen.queryByLabelText("Request a refund")).toBeNull();
  });
});

describe("Ticket wallet", () => {
  function serveTickets(items: IssuedTicket[]) {
    mockClient.get.mockImplementation((url: string) =>
      url.startsWith("/api/v1/me/tickets") ? Promise.resolve({ items }) : Promise.resolve({}),
    );
  }

  it("shows a friendly error and retry when there is nothing saved", async () => {
    mockClient.get.mockRejectedValue(ApiError.networkError("down"));
    // A save from an earlier test can land late; start from an empty phone.
    await AsyncStorage.clear();
    await renderIn(<TicketWalletScreen />);

    expect(
      await screen.findByText("Can't reach the server. Check your connection and try again.", {}, { timeout: 4000 }),
    ).toBeTruthy();
    expect(screen.getByLabelText("Try again")).toBeTruthy();
  });

  it("shows a scannable code for a valid ticket and no code for a refunded one", async () => {
    serveTickets([
      ticket({ id: "t-1", qrPayload: "live-payload" }),
      ticket({ id: "t-2", ticketCode: "TK-BBB222", qrPayload: "dead-payload", status: "REFUNDED" }),
    ]);
    await renderIn(<TicketWalletScreen />);

    expect(await screen.findByText("QR:live-payload")).toBeTruthy();
    expect(screen.queryByText("QR:dead-payload")).toBeNull();
    expect(screen.getByText("This ticket was refunded and can't be used.")).toBeTruthy();
    expect(screen.getByText("TK-BBB222")).toBeTruthy();
  });

  it("separates upcoming events from past ones", async () => {
    serveTickets([
      ticket({ id: "t-old", eventId: "event-0", eventTitle: "Old gathering", eventStartsAt: iso(-200), status: "CHECKED_IN" }),
      ticket({ id: "t-new", eventId: "event-1", eventTitle: "Coffee night" }),
    ]);
    await renderIn(<TicketWalletScreen />);

    expect(await screen.findByText("UPCOMING")).toBeTruthy();
    expect(screen.getByText("PAST AND CLOSED")).toBeTruthy();
    expect(screen.getByText("Old gathering")).toBeTruthy();
  });

  it("opens a larger code and closes it again", async () => {
    serveTickets([ticket({ qrPayload: "big-payload" })]);
    await renderIn(<TicketWalletScreen />);

    await fireEvent.press(await screen.findByLabelText(/General admission ticket TK-AAA111/));
    expect(await screen.findAllByText("QR:big-payload")).toHaveLength(2);
    await fireEvent.press(screen.getAllByLabelText("Close ticket").at(-1)!);
    await waitFor(() => expect(screen.getAllByText("QR:big-payload")).toHaveLength(1));
  });

  it("keeps the tickets on the phone and shows them without a connection", async () => {
    serveTickets([ticket({ qrPayload: "saved-payload" })]);
    const first = await renderIn(<TicketWalletScreen />);
    await screen.findByText("QR:saved-payload");
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(await AsyncStorage.getItem(walletKey("user-1"))).toContain("saved-payload");
    first.unmount();

    mockClient.get.mockRejectedValue(ApiError.networkError("down"));
    const second = await renderIn(<TicketWalletScreen />);

    expect(await screen.findByText("QR:saved-payload")).toBeTruthy();
    expect(screen.getByText(/You're offline/)).toBeTruthy();
    second.unmount();
  });
});
