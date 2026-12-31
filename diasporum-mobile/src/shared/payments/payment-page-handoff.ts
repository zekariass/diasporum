/**
 * How an in-app payment screen gets the provider page it shows.
 *
 * The page's address never goes in the route: every route can be opened by a link
 * (diasporummobile://…), so an address there could be anyone's page, shown under our
 * "Secure checkout" header. The route carries only the order id. The screen that has just
 * received the page from the server (placing the order, an order's "Complete payment") leaves it
 * here, in memory and briefly, so the payment screen can open it at once; otherwise the payment
 * screen asks the server for the order's page. Premium and ad-funds payments have no endpoint that
 * returns the page again, so without the hand-off their screens say checkout is unavailable.
 *
 * Other server answers a payment screen shows travel the same way (`handOffServerData`): bank
 * transfer instructions (account, amount, payment reference), which no endpoint returns again,
 * and a ticket hold (type, quantity, expiry), which the checkout can also ask the server for.
 */
import { useEffect, useState } from "react";

import { isPaymentOrderId, safePaymentUrl } from "./hosted-payment";

/** shop and ticket: by order id; billing (Premium) and adDeposit: by billing payment id. */
export type PaymentPageKind = "shop" | "ticket" | "billing" | "adDeposit";

export interface PaymentPage {
  url: string;
  returnUrlPrefix: string | null;
}

/** The payment fields of an order as the server returns them (shop and ticket orders alike). */
export interface ServerPaymentPage {
  paymentUrl?: string | null;
  paymentReturnUrlPrefix?: string | null;
}

export type PaymentPageState =
  | { kind: "loading" }
  | ({ kind: "ready" } & PaymentPage)
  /** `none`: the server has no page open for the order; `failed`: it couldn't be asked. */
  | { kind: "unavailable"; reason: "none" | "failed" };

/** Long enough to cover the navigation to the payment screen, short enough to never be reused. */
const HANDOFF_TTL_MS = 2 * 60 * 1000;
const handedOff = new Map<string, PaymentPage & { at: number }>();

const keyOf = (kind: PaymentPageKind, orderId: string) => `${kind}:${orderId}`;

/** Leaves the page the server just returned for an order, for the payment screen about to open. */
export function handOffPaymentPage(kind: PaymentPageKind, orderId: string, order: ServerPaymentPage): void {
  const now = Date.now();
  for (const [key, entry] of handedOff) {
    if (now - entry.at > HANDOFF_TTL_MS) handedOff.delete(key);
  }
  const url = safePaymentUrl(order.paymentUrl);
  if (url) {
    handedOff.set(keyOf(kind, orderId), { url, returnUrlPrefix: order.paymentReturnUrlPrefix ?? null, at: now });
  } else {
    handedOff.delete(keyOf(kind, orderId));
  }
}

/** The page handed off for an order, while it is fresh. */
export function handedOffPaymentPage(kind: PaymentPageKind, orderId: string): PaymentPage | null {
  const entry = handedOff.get(keyOf(kind, orderId));
  if (!entry || Date.now() - entry.at > HANDOFF_TTL_MS) return null;
  return { url: entry.url, returnUrlPrefix: entry.returnUrlPrefix };
}

/**
 * Server answers handed to the screen about to show them. `billingTransfer` and `adTransfer`: the
 * checkout result of a bank transfer, by billing payment id; `ticketHold`: a reservation, by its id.
 */
export type ServerDataKind = "billingTransfer" | "adTransfer" | "ticketHold";

const DATA_TTL_MS: Record<ServerDataKind, number> = {
  // The buyer may leave to make the transfer and come back to send the proof.
  billingTransfer: 30 * 60 * 1000,
  adTransfer: 30 * 60 * 1000,
  // The hold has its own expiry; this only covers the navigation to checkout.
  ticketHold: HANDOFF_TTL_MS,
};
const handedOffData = new Map<string, { value: unknown; at: number; ttl: number }>();

const dataKeyOf = (kind: ServerDataKind, id: string) => `${kind}:${id}`;

/** Leaves what the server just returned for `id`, for the screen about to show it. */
export function handOffServerData<T>(kind: ServerDataKind, id: string, value: T): void {
  const now = Date.now();
  for (const [key, entry] of handedOffData) {
    if (now - entry.at > entry.ttl) handedOffData.delete(key);
  }
  handedOffData.set(dataKeyOf(kind, id), { value, at: now, ttl: DATA_TTL_MS[kind] });
}

/** What was handed off for `id`, while it is fresh. */
export function handedOffServerData<T>(kind: ServerDataKind, id: string): T | null {
  const entry = handedOffData.get(dataKeyOf(kind, id));
  if (!entry || Date.now() - entry.at > entry.ttl) return null;
  return entry.value as T;
}

/** What was handed off for `id` when the screen opened (null without a valid id or a hand-off). */
export function useHandedOffServerData<T>(kind: ServerDataKind, id: string | undefined): T | null {
  const [value] = useState<T | null>(() =>
    isPaymentOrderId(id) ? handedOffServerData<T>(kind, id) : null,
  );
  return value;
}

export function resetPaymentPagesForTests(): void {
  handedOff.clear();
  handedOffData.clear();
}

function pageOf(order: ServerPaymentPage): PaymentPageState {
  const url = safePaymentUrl(order.paymentUrl);
  return url
    ? { kind: "ready", url, returnUrlPrefix: order.paymentReturnUrlPrefix ?? null }
    : { kind: "unavailable", reason: "none" };
}

/**
 * The page the payment screen for `orderId` shows: the one handed off by the screen that opened
 * it, else the order's page as the server reports it (`fetchOrder`, stable across renders). With
 * no `fetchOrder`, only a handed-off page is ever shown.
 */
export function usePaymentPage(
  kind: PaymentPageKind,
  orderId: string | undefined,
  fetchOrder?: (orderId: string) => Promise<ServerPaymentPage>,
): PaymentPageState {
  const [page, setPage] = useState<PaymentPageState>(() => {
    if (!isPaymentOrderId(orderId)) return { kind: "unavailable", reason: "none" };
    const handed = handedOffPaymentPage(kind, orderId);
    if (handed) return { kind: "ready", ...handed };
    return fetchOrder ? { kind: "loading" } : { kind: "unavailable", reason: "none" };
  });
  const loading = page.kind === "loading";

  useEffect(() => {
    if (!loading || !fetchOrder || !isPaymentOrderId(orderId)) return;
    let live = true;
    fetchOrder(orderId).then(
      (order) => {
        if (live) setPage(pageOf(order));
      },
      () => {
        if (live) setPage({ kind: "unavailable", reason: "failed" });
      },
    );
    return () => {
      live = false;
    };
  }, [loading, orderId, fetchOrder]);

  return page;
}
