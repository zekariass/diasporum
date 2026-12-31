/**
 * Checkout flow — server totals rendered verbatim, idempotency key sent,
 * free orders complete without payment, and a paid order is only shown as
 * paid after BOTH a PaymentSheet success and a PAID order fetch.
 */
import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import TicketCheckoutScreen from "@/features/events/screens/ticket-checkout-screen";
import type { TicketOrder } from "@/features/events/types/ticket-types";
import { handOffTicketCheckout } from "@/features/events/hooks/use-ticket-hold";
import { handedOffPaymentPage, resetPaymentPagesForTests } from "@/shared/payments/payment-page-handoff";

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: jest.fn(() => true) };
const mockClient = { get: jest.fn(), post: jest.fn(), put: jest.fn(), patch: jest.fn(), delete: jest.fn() };
const mockPay = jest.fn();
let mockStripe: "ready" | "no-key" | "no-native-module" = "ready";
// The route carries ids (and an editable promo prefill) only; the hold comes from the server.
const defaultParams = {
  reservationId: "res-1",
  eventId: "event-1",
  promo: "EARLY",
};
/** The hold as the server returned it (reserve / resume), handed to checkout by the event page. */
const HOLD = {
  id: "res-1",
  eventId: "event-1",
  ticketTypeId: "type-1",
  quantity: 2,
  status: "ACTIVE",
  expiresAt: "2099-01-01T00:00:00Z",
};
let mockParams: Record<string, string | undefined> = { ...defaultParams };

jest.mock("@/global.css", () => ({}));
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
jest.mock("react-native-qrcode-svg", () => () => null);
jest.mock("expo-crypto", () => ({ randomUUID: () => "attempt-key-1" }));
jest.mock("expo-router", () => ({
  useRouter: () => mockRouter,
  useLocalSearchParams: () => mockParams,
  // Getter: safe-back reads `router` at import time, before mockRouter exists.
  get router() {
    return mockRouter;
  },
}));
jest.mock("@/core/session/session-provider", () => ({
  useSession: () => ({ apiClient: mockClient, session: null }),
}));
jest.mock("@/features/events/utils/stripe-payment", () => ({
  stripeAvailability: () => mockStripe,
  payWithPaymentSheet: (secret: string) => mockPay(secret),
}));

function order(overrides: Partial<TicketOrder> = {}): TicketOrder {
  return {
    id: "order-1",
    eventId: "event-1",
    orderNumber: "TO-ABC123",
    status: "PAYMENT_PENDING",
    currencyCode: "EUR",
    subtotalAmount: 50,
    discountAmount: 5,
    platformFeeAmount: 5.5,
    totalAmount: 50.5,
    feePaidBy: "BUYER_PAYS",
    quantity: 2,
    ticketTypeId: "type-1",
    paymentProvider: "STRIPE",
    createdAt: "2030-01-01T00:00:00Z",
    paidAt: null,
    expiresAt: "2099-01-01T00:15:00Z",
    clientSecret: "pi_123_secret_abc",
    tickets: null,
    ...overrides,
  };
}

const TICKET = {
  id: "t-1",
  eventId: "event-1",
  eventTitle: "Coffee night",
  eventStartsAt: "2030-02-01T18:00:00Z",
  ticketTypeId: "type-1",
  ticketTypeName: "General admission",
  ticketCode: "TK-ABCDEF123456",
  qrPayload: "payload",
  status: "VALID" as const,
  checkedInAt: null,
  holderName: null,
  orderId: "order-1",
};

beforeEach(() => {
  jest.clearAllMocks();
  mockStripe = "ready";
  mockParams = { ...defaultParams };
  resetPaymentPagesForTests();
  handOffTicketCheckout(HOLD, null);
  mockClient.get.mockImplementation((url: string) => {
    if (url === "/api/v1/events/event-1/ticket-types") {
      return Promise.resolve({
        items: [{ id: "type-1", name: "General admission", priceAmount: 25, currencyCode: "EUR" }],
      });
    }
    if (url === "/api/v1/events/event-1") {
      return Promise.resolve({
        event: { title: "Coffee night", startsAt: "2030-02-01T18:00:00Z", timezone: "Europe/Berlin" },
      });
    }
    return Promise.resolve({});
  });
});

function renderCheckout() {
  return render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 0, left: 0, right: 0, bottom: 0 },
      }}
    >
      <TicketCheckoutScreen />
    </SafeAreaProvider>,
  );
}

describe("Ticket checkout", () => {
  it("creates the order with the promo and a client idempotency key and shows server totals", async () => {
    mockClient.post.mockResolvedValue(order());
    await renderCheckout();
    expect(await screen.findByText("2 × General admission")).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("Continue"));

    await waitFor(() =>
      expect(mockClient.post).toHaveBeenCalledWith(
        "/api/v1/ticket-orders",
        { reservationId: "res-1", promoCode: "EARLY", idempotencyKey: "attempt-key-1" },
        { authenticated: true },
      ),
    );
    expect(await screen.findByText("€50.00")).toBeTruthy(); // subtotal
    expect(screen.getByText("− €5.00")).toBeTruthy(); // discount
    expect(screen.getByText("€5.50")).toBeTruthy(); // platform fee
    expect(screen.getByText("€50.50")).toBeTruthy(); // total — from the response
    expect(screen.getByLabelText("Pay €50.50")).toBeTruthy();
  });

  it("completes a free order without any payment", async () => {
    mockClient.post.mockResolvedValue(
      order({
        status: "PAID",
        subtotalAmount: 0,
        discountAmount: 0,
        platformFeeAmount: 0,
        totalAmount: 0,
        clientSecret: null,
        paymentProvider: null,
        tickets: [TICKET],
      }),
    );
    await renderCheckout();
    await fireEvent.press(await screen.findByLabelText("Continue"));

    expect(await screen.findByText("You're going!")).toBeTruthy();
    expect(screen.getByText("TK-ABCDEF123456")).toBeTruthy();
    expect(mockPay).not.toHaveBeenCalled();
  });

  it("only shows a paid order as paid after the server reports PAID", async () => {
    mockClient.post.mockResolvedValue(order());
    mockPay.mockResolvedValue({ kind: "succeeded" });
    const fetches: string[] = [];
    const baseGet = mockClient.get.getMockImplementation() as (u: string) => Promise<unknown>;
    mockClient.get.mockImplementation((url: string) => {
      if (url === "/api/v1/ticket-orders/order-1") {
        fetches.push(url);
        // First poll: webhook not processed yet; second: settled.
        return Promise.resolve(
          fetches.length === 1
            ? order()
            : order({ status: "PAID", clientSecret: null, paidAt: "2030-01-01T00:01:00Z", tickets: [TICKET] }),
        );
      }
      return baseGet(url);
    });

    await renderCheckout();
    await fireEvent.press(await screen.findByLabelText("Continue"));
    await fireEvent.press(await screen.findByLabelText("Pay €50.50"));

    expect(mockPay).toHaveBeenCalledWith("pi_123_secret_abc");
    expect(await screen.findByText("Confirming your payment…")).toBeTruthy();
    expect(screen.queryByText("You're going!")).toBeNull();

    expect(await screen.findByText("You're going!", {}, { timeout: 5000 })).toBeTruthy();
    expect(fetches.length).toBe(2);
  }, 15000);

  it("does not mark the order paid when the sheet is cancelled", async () => {
    mockClient.post.mockResolvedValue(order());
    mockPay.mockResolvedValue({ kind: "canceled" });
    await renderCheckout();
    await fireEvent.press(await screen.findByLabelText("Continue"));
    await fireEvent.press(await screen.findByLabelText("Pay €50.50"));

    expect(await screen.findByText(/Payment not completed/)).toBeTruthy();
    expect(screen.queryByText("You're going!")).toBeNull();
    expect(mockClient.get).not.toHaveBeenCalledWith("/api/v1/ticket-orders/order-1", expect.anything());
  });

  it("disables paying when card payments are unavailable in this build", async () => {
    mockStripe = "no-native-module";
    mockClient.post.mockResolvedValue(order());
    await renderCheckout();
    await fireEvent.press(await screen.findByLabelText("Continue"));

    expect(await screen.findByText(/need the latest app build/)).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Pay €50.50"));
    expect(mockPay).not.toHaveBeenCalled();
  });

  it("maps promo errors inline next to the promo field", async () => {
    const { ApiError } = jest.requireActual("@/core/api/api-error");
    mockClient.post.mockRejectedValue(
      new ApiError({ code: "VALIDATION_ERROR", httpStatus: 400, message: "PROMO_CODE_INVALID", backendCode: "PROMO_CODE_INVALID" }),
    );
    await renderCheckout();
    await fireEvent.press(await screen.findByLabelText("Continue"));
    expect(await screen.findByText("That promo code isn't valid.")).toBeTruthy();
  });

  it("reopens an order already in flight (orderId param) without creating a new one", async () => {
    mockParams.orderId = "order-1";
    mockClient.post.mockResolvedValue(order());
    await renderCheckout();

    expect(await screen.findByLabelText("Pay €50.50")).toBeTruthy();
    expect(mockClient.post).toHaveBeenCalledWith(
      "/api/v1/ticket-orders/order-1/resume",
      undefined,
      { authenticated: true },
    );
    expect(mockClient.post).not.toHaveBeenCalledWith(
      "/api/v1/ticket-orders",
      expect.anything(),
      expect.anything(),
    );
  });

  it("recovers when the hold was already turned into an order elsewhere", async () => {
    const { ApiError } = jest.requireActual("@/core/api/api-error");
    const baseGet = mockClient.get.getMockImplementation() as (u: string) => Promise<unknown>;
    mockClient.get.mockImplementation((url: string) => {
      if (url === "/api/v1/events/event-1/tickets/resume") {
        return Promise.resolve({ reservation: { id: "res-1" }, orderId: "order-1" });
      }
      return baseGet(url);
    });
    mockClient.post.mockImplementation((url: string) => {
      if (url === "/api/v1/ticket-orders/order-1/resume") return Promise.resolve(order());
      return Promise.reject(
        new ApiError({
          code: "CONFLICT",
          httpStatus: 409,
          message: "RESERVATION_IN_CHECKOUT",
          backendCode: "RESERVATION_IN_CHECKOUT",
        }),
      );
    });
    await renderCheckout();

    await fireEvent.press(await screen.findByLabelText("Continue"));

    expect(await screen.findByLabelText("Pay €50.50")).toBeTruthy();
    expect(mockClient.post).toHaveBeenCalledWith(
      "/api/v1/ticket-orders/order-1/resume",
      undefined,
      { authenticated: true },
    );
  });

  it("releases the hold when the buyer cancels before ordering", async () => {
    mockClient.delete.mockResolvedValue(undefined);
    await renderCheckout();
    await fireEvent.press(await screen.findByLabelText("Cancel"));
    await waitFor(() =>
      expect(mockClient.delete).toHaveBeenCalledWith("/api/v1/ticket-reservations/res-1", {
        authenticated: true,
      }),
    );
    await waitFor(() => expect(mockRouter.back).toHaveBeenCalled());
  });
  it("sends an ArifPay order to the hosted payment page instead of the PaymentSheet", async () => {
    mockStripe = "no-key"; // card payments are not needed for a hosted page
    mockClient.post.mockResolvedValue(
      order({
        currencyCode: "ETB",
        paymentProvider: "ARIFPAY",
        clientSecret: null,
        paymentUrl: "https://checkout.arifpay.net/S-1",
        paymentReturnUrlPrefix: "https://api.diasporum.test/api/v1/webhooks/ticket-payments/arifpay/return",
      }),
    );
    await renderCheckout();
    await fireEvent.press(await screen.findByLabelText("Continue"));
    const pay = await screen.findByLabelText("Pay ETB 50.50");
    await fireEvent.press(pay);
    expect(mockPay).not.toHaveBeenCalled();
    // Only the order id goes in the route; the page is handed to the payment screen in memory.
    expect(mockRouter.push).toHaveBeenCalledWith("/(app)/events/pay/order-1");
    expect(handedOffPaymentPage("ticket", "order-1")).toEqual({
      url: "https://checkout.arifpay.net/S-1",
      returnUrlPrefix: "https://api.diasporum.test/api/v1/webhooks/ticket-payments/arifpay/return",
    });
    expect(screen.queryByText(/aren't switched on/)).toBeNull();
  });
  it("shows the server's price for the held tickets before the order exists", async () => {
    const baseGet = mockClient.get.getMockImplementation() as (u: string) => Promise<unknown>;
    mockClient.get.mockImplementation((url: string) =>
      url.startsWith("/api/v1/events/event-1/tickets/quote?")
        ? Promise.resolve({
            currencyCode: "EUR",
            quantity: 2,
            subtotalAmount: 50,
            platformFeeAmount: 3.5,
            totalAmount: 53.5,
            feePaidBy: "BUYER_PAYS",
          })
        : baseGet(url),
    );
    await renderCheckout();

    expect(await screen.findByText("€53.50")).toBeTruthy();
    expect(screen.getByText("€3.50")).toBeTruthy();
    expect(screen.getByText("Service fee paid by you")).toBeTruthy();
    expect(screen.getByText(/Your promo code is applied when you continue/)).toBeTruthy();
  });

  it("starts only one payment when Pay is tapped twice in a row", async () => {
    mockClient.post.mockResolvedValue(order());
    let finish: (v: unknown) => void = () => undefined;
    mockPay.mockImplementation(() => new Promise((r) => (finish = r)));
    await renderCheckout();
    await fireEvent.press(await screen.findByLabelText("Continue"));
    const payButton = await screen.findByLabelText("Pay €50.50");

    await fireEvent.press(payButton);
    await fireEvent.press(payButton);
    expect(mockPay).toHaveBeenCalledTimes(1);

    finish({ kind: "canceled" });
    expect(await screen.findByText(/Payment not completed/)).toBeTruthy();
  });

  it("shows the expired screen straight away when the hold has already run out", async () => {
    resetPaymentPagesForTests();
    handOffTicketCheckout({ ...HOLD, expiresAt: "2000-01-01T00:00:00Z" }, null);
    await renderCheckout();
    expect(await screen.findByText("Your ticket hold expired")).toBeTruthy();
    expect(screen.getByLabelText("Back to event")).toBeTruthy();
  });

  it("checks with the server before calling an order expired, in case it was paid", async () => {
    mockParams = { ...defaultParams, orderId: "order-1" };
    mockClient.post.mockResolvedValue(order({ expiresAt: "2000-01-01T00:00:00Z" }));
    const baseGet = mockClient.get.getMockImplementation() as (u: string) => Promise<unknown>;
    mockClient.get.mockImplementation((url: string) =>
      url === "/api/v1/ticket-orders/order-1"
        ? Promise.resolve(order({ status: "PAID", clientSecret: null, tickets: [TICKET] }))
        : baseGet(url),
    );
    await renderCheckout();

    expect(await screen.findByText("You're going!")).toBeTruthy();
    expect(screen.getByText("TK-ABCDEF123456")).toBeTruthy();
  });

  it("explains a closed order in plain words", async () => {
    mockParams = { ...defaultParams, orderId: "order-1" };
    mockClient.post.mockResolvedValue(order({ status: "CANCELLED", clientSecret: null }));
    await renderCheckout();

    expect(await screen.findByText(/nothing was charged/)).toBeTruthy();
    expect(screen.queryByText(/cancelled\)/)).toBeNull();
  });
  it("prices the promo code at the quote and shows the discount before ordering", async () => {
    const baseGet = mockClient.get.getMockImplementation() as (u: string) => Promise<unknown>;
    mockClient.get.mockImplementation((url: string) =>
      url.startsWith("/api/v1/events/event-1/tickets/quote?")
        ? Promise.resolve({
            currencyCode: "EUR",
            quantity: 2,
            subtotalAmount: 50,
            platformFeeAmount: 3.5,
            totalAmount: 48.5,
            feePaidBy: "BUYER_PAYS",
            discountAmount: 5,
            promoCode: "EARLY",
          })
        : baseGet(url),
    );
    await renderCheckout();

    expect(await screen.findByText("− €5.00")).toBeTruthy();
    expect(screen.getByText("Promo code EARLY")).toBeTruthy();
    expect(mockClient.get).toHaveBeenCalledWith(
      expect.stringContaining("promoCode=EARLY"),
      { authenticated: true },
    );
  });

  it("shows a refused promo code at the field when the price is checked", async () => {
    const { ApiError } = jest.requireActual("@/core/api/api-error");
    const baseGet = mockClient.get.getMockImplementation() as (u: string) => Promise<unknown>;
    mockClient.get.mockImplementation((url: string) =>
      url.startsWith("/api/v1/events/event-1/tickets/quote?")
        ? Promise.reject(
            new ApiError({ code: "VALIDATION_ERROR", httpStatus: 400, message: "PROMO_CODE_INVALID", backendCode: "PROMO_CODE_INVALID" }),
          )
        : baseGet(url),
    );
    await renderCheckout();

    expect(await screen.findByText("That promo code isn't valid.")).toBeTruthy();
  });
});

describe("Where the ticket hold comes from", () => {
  const RESUME = "/api/v1/events/event-1/tickets/resume";

  /** No hand-off (the screen was opened by a link); the server answers resume with `resume`. */
  function openedFromLink(resume: () => Promise<unknown>) {
    resetPaymentPagesForTests();
    const baseGet = mockClient.get.getMockImplementation() as (u: string) => Promise<unknown>;
    mockClient.get.mockImplementation((url: string) => (url === RESUME ? resume() : baseGet(url)));
  }

  it("prices the server's hold, not a quantity, type or expiry named in the link", async () => {
    openedFromLink(() => Promise.resolve({ reservation: HOLD, orderId: null }));
    mockParams = {
      ...defaultParams,
      quantity: "10",
      ticketTypeId: "type-9",
      expiresAt: "2000-01-01T00:00:00Z",
    };
    await renderCheckout();

    expect(await screen.findByText("2 × General admission")).toBeTruthy();
    expect(screen.queryByText(/^10 ×/)).toBeNull();
    expect(screen.queryByText("Your ticket hold expired")).toBeNull();
    await waitFor(() =>
      expect(mockClient.get).toHaveBeenCalledWith(
        expect.stringMatching(/^\/api\/v1\/events\/event-1\/tickets\/quote\?ticketTypeId=type-1&quantity=2/),
        { authenticated: true },
      ),
    );
    expect(mockClient.get).not.toHaveBeenCalledWith(expect.stringContaining("quantity=10"), expect.anything());
  });

  it("says the hold is gone when the server has none, whatever the link says", async () => {
    openedFromLink(() => Promise.resolve({ reservation: null, orderId: null }));
    mockParams = { ...defaultParams, quantity: "2", ticketTypeId: "type-1", expiresAt: "2099-01-01T00:00:00Z" };
    await renderCheckout();

    expect(await screen.findByText("Your ticket hold expired")).toBeTruthy();
    expect(screen.queryByLabelText("Continue")).toBeNull();
  });

  it("does not take another reservation's hold", async () => {
    openedFromLink(() => Promise.resolve({ reservation: { ...HOLD, id: "res-2" }, orderId: null }));
    await renderCheckout();

    expect(await screen.findByText("Your ticket hold expired")).toBeTruthy();
    expect(screen.queryByLabelText("Continue")).toBeNull();
  });

  it("explains when the hold can't be loaded, with a way back", async () => {
    openedFromLink(() => Promise.reject(new Error("offline")));
    await renderCheckout();

    expect(await screen.findByText("We couldn't load your ticket hold. Go back to the event and try again.")).toBeTruthy();
    expect(screen.queryByLabelText("Continue")).toBeNull();
    expect(screen.getByLabelText("Back to event")).toBeTruthy();
  });

  it("uses the hold the event page handed over without asking again", async () => {
    await renderCheckout();
    expect(await screen.findByText("2 × General admission")).toBeTruthy();
    expect(mockClient.get).not.toHaveBeenCalledWith(RESUME, expect.anything());
  });
});
