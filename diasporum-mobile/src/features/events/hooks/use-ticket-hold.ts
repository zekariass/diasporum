/**
 * The ticket hold a checkout works on: its ticket type, quantity and expiry. These come from the
 * server, never from the route: any route can be opened by a link, and the review step prices
 * what the hold says. The event page (or an order's "Continue to payment") hands the hold it just
 * got from the server to checkout in memory; otherwise checkout asks the server for the buyer's
 * open hold on the event (GET /events/{eventId}/tickets/resume).
 */
import { useEffect, useState } from "react";

import { isPaymentOrderId } from "@/shared/payments/hosted-payment";
import { handOffServerData, handedOffServerData } from "@/shared/payments/payment-page-handoff";
import type { TicketApi } from "../services/ticket-api";
import type { Reservation } from "../types/ticket-types";

export type TicketHoldState =
  | { kind: "loading" }
  | { kind: "ready"; hold: Reservation }
  /** `none`: the server holds nothing under this id for the buyer; `failed`: it couldn't be asked. */
  | { kind: "missing"; reason: "none" | "failed" };

/**
 * Leaves the hold for the checkout screen and returns that screen's route, which carries ids
 * only (`orderId`: the order already in flight for the hold, which checkout reopens).
 */
export function handOffTicketCheckout(hold: Reservation, orderId: string | null): string {
  handOffServerData("ticketHold", hold.id, hold);
  const params = new URLSearchParams({ eventId: hold.eventId });
  if (orderId) params.set("orderId", orderId);
  return `/(app)/events/checkout/${encodeURIComponent(hold.id)}?${params.toString()}`;
}

export function useTicketHold(
  ticketApi: TicketApi,
  reservationId: string | undefined,
  eventId: string | undefined,
): TicketHoldState {
  const [state, setState] = useState<TicketHoldState>(() => {
    if (!isPaymentOrderId(reservationId) || !eventId) return { kind: "missing", reason: "none" };
    const handed = handedOffServerData<Reservation>("ticketHold", reservationId);
    return handed && handed.eventId === eventId ? { kind: "ready", hold: handed } : { kind: "loading" };
  });
  const loading = state.kind === "loading";

  useEffect(() => {
    if (!loading || !reservationId || !eventId) return;
    let live = true;
    ticketApi.resumeCheckout(eventId).then(
      (open) => {
        if (!live) return;
        const hold = open.reservation;
        setState(hold && hold.id === reservationId ? { kind: "ready", hold } : { kind: "missing", reason: "none" });
      },
      () => {
        if (live) setState({ kind: "missing", reason: "failed" });
      },
    );
    return () => {
      live = false;
    };
  }, [loading, ticketApi, reservationId, eventId]);

  return state;
}
