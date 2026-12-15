/**
 * Ticket buyer API — TicketBuyerController (/api/v1). Kept separate from
 * event-api.ts: a different backend controller and domain (holds, orders,
 * money, idempotency) with its own error map and tests. Every call is
 * authenticated; errors propagate as ApiError (see ticket-errors.ts).
 */

import type { ApiClient } from "@/core/api/api-client";
import type {
  CheckoutResume,
  CreateOrderRequest,
  IssuedTicket,
  IssuedTicketStatus,
  RefundRequest,
  Reservation,
  ReserveRequest,
  TicketOrder,
  TicketOrderPage,
  TicketQuote,
  TicketRefund,
  TicketType,
} from "../types/ticket-types";

const AUTH = { authenticated: true } as const;

function query(params: [string, string | number | undefined][]): string {
  const parts = params
    .filter(([, v]) => v !== undefined && v !== "")
    .map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`);
  return parts.length ? `?${parts.join("&")}` : "";
}

export function createTicketApi(client: ApiClient) {
  return {
    /** Active ticket types; `[]` when the event is not on sale. */
    ticketTypes: (eventId: string) =>
      client.get<{ items: TicketType[] }>(
        `/api/v1/events/${eventId}/ticket-types`,
        AUTH,
      ),

    /** Server-side total for a selection; holds nothing. */
    quote: (eventId: string, ticketTypeId: string, quantity: number, promoCode?: string) =>
      client.get<TicketQuote>(
        `/api/v1/events/${eventId}/tickets/quote${query([
          ["ticketTypeId", ticketTypeId],
          ["quantity", quantity],
          ["promoCode", promoCode],
        ])}`,
        AUTH,
      ),

    /** Holds inventory until `expiresAt` (replaces the buyer's earlier hold). */
    reserve: (eventId: string, req: ReserveRequest) =>
      client.post<Reservation>(
        `/api/v1/events/${eventId}/tickets/reserve`,
        req,
        AUTH,
      ),

    releaseReservation: (reservationId: string) =>
      client.delete<void>(`/api/v1/ticket-reservations/${reservationId}`, AUTH),

    /** The buyer's in-flight checkout for the event (hold and/or live order). */
    resumeCheckout: (eventId: string) =>
      client.get<CheckoutResume>(`/api/v1/events/${eventId}/tickets/resume`, AUTH),

    /** Promo codes apply here (not at reserve). */
    createOrder: (req: CreateOrderRequest) =>
      client.post<TicketOrder>("/api/v1/ticket-orders", req, AUTH),

    order: (orderId: string) =>
      client.get<TicketOrder>(`/api/v1/ticket-orders/${orderId}`, AUTH),

    /**
     * Re-opens an unfinished order — unlike GET /ticket-orders/{id} this
     * returns a fresh clientSecret (Stripe) or the hosted payment page (ArifPay),
     * and confirms the order server-side when the provider reports it paid.
     */
    resumeOrder: (orderId: string) =>
      client.post<TicketOrder>(`/api/v1/ticket-orders/${orderId}/resume`, undefined, AUTH),

    cancelOrder: (orderId: string) =>
      client.post<TicketOrder>(
        `/api/v1/ticket-orders/${orderId}/cancel`,
        undefined,
        AUTH,
      ),

    requestRefund: (orderId: string, req: RefundRequest) =>
      client.post<{ items: TicketRefund[] }>(
        `/api/v1/ticket-orders/${orderId}/refund-requests`,
        req,
        AUTH,
      ),

    myOrders: (cursor?: string, limit = 20) =>
      client.get<TicketOrderPage>(
        `/api/v1/me/ticket-orders${query([
          ["cursor", cursor],
          ["limit", limit],
        ])}`,
        AUTH,
      ),

    myTickets: (filters: { eventId?: string; status?: IssuedTicketStatus } = {}) =>
      client.get<{ items: IssuedTicket[] }>(
        `/api/v1/me/tickets${query([
          ["eventId", filters.eventId],
          ["status", filters.status],
        ])}`,
        AUTH,
      ),
  };
}

export type TicketApi = ReturnType<typeof createTicketApi>;
