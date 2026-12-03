/**
 * Ticket buyer API service tests — exact paths, bodies and auth against
 * TicketBuyerController. Mock ApiClient, no network.
 */
import { createTicketApi } from "@/features/events/services/ticket-api";

const client = {
  get: jest.fn(() => Promise.resolve({})),
  post: jest.fn(() => Promise.resolve({})),
  put: jest.fn(() => Promise.resolve({})),
  patch: jest.fn(() => Promise.resolve({})),
  delete: jest.fn(() => Promise.resolve({})),
};

const api = createTicketApi(client as never);
const AUTH = { authenticated: true };

beforeEach(() => jest.clearAllMocks());

describe("ticketApi", () => {
  it("loads an event's ticket types", async () => {
    await api.ticketTypes("event-1");
    expect(client.get).toHaveBeenCalledWith("/api/v1/events/event-1/ticket-types", AUTH);
  });

  it("reserves with only ticketTypeId and quantity (no promo at reserve)", async () => {
    await api.reserve("event-1", { ticketTypeId: "type-1", quantity: 2 });
    expect(client.post).toHaveBeenCalledWith(
      "/api/v1/events/event-1/tickets/reserve",
      { ticketTypeId: "type-1", quantity: 2 },
      AUTH,
    );
  });

  it("releases a reservation", async () => {
    await api.releaseReservation("res-1");
    expect(client.delete).toHaveBeenCalledWith("/api/v1/ticket-reservations/res-1", AUTH);
  });

  it("checks for an in-flight checkout to resume", async () => {
    await api.resumeCheckout("event-1");
    expect(client.get).toHaveBeenCalledWith("/api/v1/events/event-1/tickets/resume", AUTH);
  });

  it("creates an order passing promoCode and idempotencyKey through verbatim", async () => {
    await api.createOrder({
      reservationId: "res-1",
      promoCode: "EARLY",
      idempotencyKey: "key-123",
    });
    expect(client.post).toHaveBeenCalledWith(
      "/api/v1/ticket-orders",
      { reservationId: "res-1", promoCode: "EARLY", idempotencyKey: "key-123" },
      AUTH,
    );
  });

  it("loads, resumes and cancels an order", async () => {
    await api.order("order-1");
    expect(client.get).toHaveBeenCalledWith("/api/v1/ticket-orders/order-1", AUTH);
    await api.resumeOrder("order-1");
    expect(client.post).toHaveBeenCalledWith(
      "/api/v1/ticket-orders/order-1/resume",
      undefined,
      AUTH,
    );
    await api.cancelOrder("order-1");
    expect(client.post).toHaveBeenCalledWith(
      "/api/v1/ticket-orders/order-1/cancel",
      undefined,
      AUTH,
    );
  });

  it("requests a refund with a reason (and optional ticket ids)", async () => {
    await api.requestRefund("order-1", { reason: "Can't attend" });
    expect(client.post).toHaveBeenCalledWith(
      "/api/v1/ticket-orders/order-1/refund-requests",
      { reason: "Can't attend" },
      AUTH,
    );
    await api.requestRefund("order-1", { ticketIds: ["t-1"], reason: "One guest dropped" });
    expect(client.post).toHaveBeenLastCalledWith(
      "/api/v1/ticket-orders/order-1/refund-requests",
      { ticketIds: ["t-1"], reason: "One guest dropped" },
      AUTH,
    );
  });

  it("pages my orders with an encoded cursor and limit", async () => {
    await api.myOrders();
    expect(client.get).toHaveBeenCalledWith("/api/v1/me/ticket-orders?limit=20", AUTH);
    await api.myOrders("a+b/c=", 10);
    expect(client.get).toHaveBeenLastCalledWith(
      `/api/v1/me/ticket-orders?cursor=${encodeURIComponent("a+b/c=")}&limit=10`,
      AUTH,
    );
  });

  it("lists my tickets with optional event and status filters", async () => {
    await api.myTickets();
    expect(client.get).toHaveBeenCalledWith("/api/v1/me/tickets", AUTH);
    await api.myTickets({ eventId: "event-1", status: "VALID" });
    expect(client.get).toHaveBeenLastCalledWith(
      "/api/v1/me/tickets?eventId=event-1&status=VALID",
      AUTH,
    );
  });
});
