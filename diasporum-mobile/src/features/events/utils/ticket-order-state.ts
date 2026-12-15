/**
 * Pure ticketing display/state rules. Nothing here derives money — amounts
 * come from the server and are only formatted.
 */

import { formatAmount } from "@/features/billing/utils/billing-format";
import type { TicketSummary } from "../types/event-types";
import { formatDayMonth } from "./event-time";
import type {
  IssuedTicket,
  IssuedTicketStatus,
  TicketOrder,
  TicketOrderStatus,
  TicketType,
} from "../types/ticket-types";

export type StatusTone = "success" | "warning" | "error" | "neutral" | "info";

const ORDER_LABELS: Record<TicketOrderStatus, string> = {
  PENDING: "Pending",
  RESERVED: "Awaiting checkout",
  PAYMENT_PENDING: "Awaiting payment",
  PAID: "Paid",
  CANCELLED: "Cancelled",
  REFUND_REQUESTED: "Refund requested",
  PARTIALLY_REFUNDED: "Partially refunded",
  REFUNDED: "Refunded",
  EXPIRED: "Expired",
};

const ORDER_TONES: Record<TicketOrderStatus, StatusTone> = {
  PENDING: "warning",
  RESERVED: "warning",
  PAYMENT_PENDING: "warning",
  PAID: "success",
  CANCELLED: "neutral",
  REFUND_REQUESTED: "info",
  PARTIALLY_REFUNDED: "info",
  REFUNDED: "neutral",
  EXPIRED: "neutral",
};

export function orderStatusLabel(status: string): string {
  return ORDER_LABELS[status as TicketOrderStatus] ?? status;
}

export function orderStatusTone(status: string): StatusTone {
  return ORDER_TONES[status as TicketOrderStatus] ?? "neutral";
}

/** One friendly sentence about what an order status means for the buyer. */
export function orderStatusNote(status: string): string | null {
  switch (status) {
    case "PENDING":
    case "RESERVED":
      return "Your tickets are held for you. Finish checkout before the timer runs out.";
    case "PAYMENT_PENDING":
      return "We're waiting for your payment. If you already paid, this will update in a moment.";
    case "CANCELLED":
      return "This order was cancelled and no tickets were issued.";
    case "EXPIRED":
      return "The hold ran out before payment, so the tickets were released.";
    case "REFUND_REQUESTED":
      return "Your refund request is with the organiser. We'll update this order when it is decided.";
    case "PARTIALLY_REFUNDED":
      return "Some of the tickets on this order were refunded.";
    case "REFUNDED":
      return "This order was refunded. The money goes back to your original payment method.";
    default:
      return null;
  }
}

/** Copy for the checkout "order closed" screen. */
export function closedOrderMessage(status: string): string {
  switch (status) {
    case "CANCELLED":
      return "This order was cancelled, so nothing was charged. You can pick tickets again from the event page.";
    case "EXPIRED":
      return "The hold ran out before payment, so the tickets were released. You can pick them again from the event page.";
    case "REFUND_REQUESTED":
    case "PARTIALLY_REFUNDED":
    case "REFUNDED":
      return "This order has already been paid and is now in the refund process. Open it to see where it stands.";
    default:
      return "This order is no longer open. You can pick tickets again from the event page.";
  }
}

/** Unpaid and still open — shows the expiry countdown. */
export function isAwaitingPayment(status: string): boolean {
  return status === "PENDING" || status === "RESERVED" || status === "PAYMENT_PENDING";
}

/** Mirrors the backend's cancellable states (RESERVED / PAYMENT_PENDING). */
export function canCancelOrder(status: string): boolean {
  return status === "RESERVED" || status === "PAYMENT_PENDING";
}

/**
 * Paid orders (fully or partially) may request a refund while at least one
 * ticket is still VALID. When tickets are unknown (list rows) the backend is
 * the judge; policy (NO_REFUNDS / window) is only enforced server-side.
 */
export function canRequestRefund(order: Pick<TicketOrder, "status" | "tickets">): boolean {
  if (order.status !== "PAID" && order.status !== "PARTIALLY_REFUNDED") return false;
  if (!order.tickets) return true;
  return order.tickets.some((t) => t.status === "VALID");
}

const TICKET_LABELS: Record<IssuedTicketStatus, string> = {
  VALID: "Valid",
  CHECKED_IN: "Checked in",
  CANCELLED: "Cancelled",
  REFUNDED: "Refunded",
  EXPIRED: "Expired",
  TRANSFERRED: "Transferred",
};

const TICKET_TONES: Record<IssuedTicketStatus, StatusTone> = {
  VALID: "success",
  CHECKED_IN: "info",
  CANCELLED: "neutral",
  REFUNDED: "neutral",
  EXPIRED: "neutral",
  TRANSFERRED: "neutral",
};

export function ticketStatusLabel(status: string): string {
  return TICKET_LABELS[status as IssuedTicketStatus] ?? status;
}

export function ticketStatusTone(status: string): StatusTone {
  return TICKET_TONES[status as IssuedTicketStatus] ?? "neutral";
}

/** A ticket that can still get its holder in (shown with a live QR). */
export function isTicketLive(status: string): boolean {
  return status === "VALID";
}

/** Why a ticket without a live QR can't be used, in a few friendly words. */
export function ticketStatusNote(status: string): string | null {
  switch (status) {
    case "CHECKED_IN":
      return "Already scanned at the door.";
    case "REFUNDED":
      return "This ticket was refunded and can't be used.";
    case "CANCELLED":
      return "This ticket was cancelled and can't be used.";
    case "EXPIRED":
      return "This ticket expired.";
    case "TRANSFERRED":
      return "This ticket was transferred to someone else.";
    default:
      return null;
  }
}

/** Whole seconds until `expiresAt` (never negative); 0 when absent/invalid. */
export function remainingSeconds(expiresAt: string | null | undefined, now: number = Date.now()): number {
  if (!expiresAt) return 0;
  const end = Date.parse(expiresAt);
  if (Number.isNaN(end)) return 0;
  return Math.max(0, Math.floor((end - now) / 1000));
}

/** "mm:ss" (or "h:mm:ss" past an hour). */
export function formatCountdown(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(sec)}` : `${pad(m)}:${pad(sec)}`;
}

export function formatPrice(amount: number, currencyCode: string): string {
  return amount === 0 ? "Free" : formatAmount(amount, currencyCode);
}

/**
 * Price line for an event from its active ticket types: "Free", a single
 * price, "Free – {highest}" for mixed free/paid, or "From {lowest}".
 * null when nothing is on sale (not ticketed).
 */
export function priceSummary(types: TicketType[]): string | null {
  const active = types.filter((t) => t.active);
  if (active.length === 0) return null;
  const lowest = active.reduce((min, t) => (t.priceAmount < min.priceAmount ? t : min));
  const allSame = active.every(
    (t) => t.priceAmount === lowest.priceAmount && t.currencyCode === lowest.currencyCode,
  );
  if (allSame) return formatPrice(lowest.priceAmount, lowest.currencyCode);
  if (lowest.priceAmount === 0) {
    const highest = active.reduce((max, t) => (t.priceAmount > max.priceAmount ? t : max));
    return `Free – ${formatPrice(highest.priceAmount, highest.currencyCode)}`;
  }
  return `From ${formatPrice(lowest.priceAmount, lowest.currencyCode)}`;
}

export type Availability =
  | { kind: "available"; label: string; remaining: number }
  | { kind: "sold-out"; label: string }
  | { kind: "not-started"; label: string }
  | { kind: "ended"; label: string };

/** Sales window first (mirrors the backend's TICKET_SALES_CLOSED), then stock. */
export function availability(type: TicketType, now: number = Date.now()): Availability {
  if (type.salesStartAt && Date.parse(type.salesStartAt) > now) {
    return { kind: "not-started", label: "Sales not open yet" };
  }
  if (type.salesEndAt && Date.parse(type.salesEndAt) <= now) {
    return { kind: "ended", label: "Sales ended" };
  }
  if (type.quantityAvailable <= 0) return { kind: "sold-out", label: "Sold out" };
  const label = type.quantityAvailable <= 10 ? `${type.quantityAvailable} left` : "Available";
  return { kind: "available", label, remaining: type.quantityAvailable };
}

/** Price line for what can be bought now, so a sold-out cheap type does not set
 *  the "from" price; the full list when nothing can be bought. */
export function buyablePriceSummary(types: TicketType[], now: number = Date.now()): string | null {
  const open = types.filter((t) => availability(t, now).kind === "available");
  return priceSummary(open.length ? open : types);
}

/** Why nothing can be bought: the shared reason, or a neutral line when the
 *  types differ. */
export function unavailableLabel(types: TicketType[], now: number = Date.now()): string {
  const labels = new Set(types.map((t) => availability(t, now).label));
  return labels.size === 1 ? [...labels][0] : "No tickets on sale";
}

/** Upper bound for the quantity stepper. */
export function maxSelectable(type: TicketType): number {
  return Math.max(0, Math.min(type.maxPerOrder, type.quantityAvailable));
}

/** True when nothing can be bought right now (all types sold out / closed). */
export function allUnavailable(types: TicketType[], now: number = Date.now()): boolean {
  return types.every((t) => availability(t, now).kind !== "available");
}

export interface TicketGroup {
  eventId: string;
  eventTitle: string;
  eventStartsAt: string;
  data: IssuedTicket[];
}

/** Groups wallet tickets by event, preserving the server's order (starts_at). */
export function groupTicketsByEvent(tickets: IssuedTicket[]): TicketGroup[] {
  const groups = new Map<string, TicketGroup>();
  for (const t of tickets) {
    let g = groups.get(t.eventId);
    if (!g) {
      g = { eventId: t.eventId, eventTitle: t.eventTitle, eventStartsAt: t.eventStartsAt, data: [] };
      groups.set(t.eventId, g);
    }
    g.data.push(t);
  }
  return [...groups.values()];
}

const FEE_NOTES: Record<string, string> = {
  BUYER_PAYS: "Service fee paid by you",
  SPLIT: "Service fee shared with the organiser",
  ORGANISER_ABSORBS: "Service fee covered by the organiser",
};

export function feeNote(feePaidBy: string | null): string | null {
  return feePaidBy ? (FEE_NOTES[feePaidBy] ?? null) : null;
}

/** The refund terms in a few words, from the event's policy. */
export function refundLine(
  tickets: TicketSummary,
  timeZone: string,
  now: number = Date.now(),
): string {
  if (tickets.refundPolicy === "NO_REFUNDS") return "No refunds";
  if (!tickets.refundUntil) return "Refunds at the organiser's discretion";
  return Date.parse(tickets.refundUntil) > now
    ? `Refundable until ${formatDayMonth(tickets.refundUntil, timeZone)}`
    : "Refund window closed";
}

/** The event is over this long after it starts when its end isn't known to the wallet. */
const WALLET_GRACE_MS = 12 * 60 * 60 * 1000;

const CLOSED_TICKET_STATUSES = new Set(["CANCELLED", "REFUNDED", "EXPIRED", "TRANSFERRED"]);

export interface WalletSections {
  upcoming: TicketGroup[];
  past: TicketGroup[];
}

/**
 * Splits wallet groups into what the buyer still needs (events that haven't
 * ended, soonest first) and what is done (over, or every ticket refunded /
 * cancelled; most recent first).
 */
export function splitWalletGroups(groups: TicketGroup[], now: number = Date.now()): WalletSections {
  const upcoming: TicketGroup[] = [];
  const past: TicketGroup[] = [];
  for (const g of groups) {
    const start = Date.parse(g.eventStartsAt);
    const over = !Number.isNaN(start) && start + WALLET_GRACE_MS < now;
    const allClosed = g.data.every((t) => CLOSED_TICKET_STATUSES.has(t.status));
    (over || allClosed ? past : upcoming).push(g);
  }
  const at = (g: TicketGroup) => Date.parse(g.eventStartsAt) || 0;
  upcoming.sort((a, b) => at(a) - at(b));
  past.sort((a, b) => at(b) - at(a));
  return { upcoming, past };
}

const OPEN_ENDED_MS = 3 * 60 * 60 * 1000;

export type EventPhase = "draft" | "cancelled" | "ended" | "started" | "upcoming";

/** Where an event is in its life, from the buyer's point of view. */
export function eventPhase(
  e: { status: string; cancelledAt: string | null; startsAt: string; endsAt: string | null },
  now: number = Date.now(),
): EventPhase {
  if (e.cancelledAt) return "cancelled";
  if (e.status === "DRAFT") return "draft";
  const start = Date.parse(e.startsAt);
  // An event without an end time is treated as running for a few hours.
  const end = e.endsAt ? Date.parse(e.endsAt) : start + OPEN_ENDED_MS;
  if (!Number.isNaN(end) && end <= now) return "ended";
  if (!Number.isNaN(start) && start < now) return "started";
  return "upcoming";
}

/** "Sales open 14 Dec" when every type is still waiting for its sales start; null otherwise. */
export function salesOpenLabel(types: TicketType[], timeZone: string, now: number = Date.now()): string | null {
  const active = types.filter((t) => t.active !== false);
  if (active.length === 0) return null;
  const starts = active.map((t) => (t.salesStartAt ? Date.parse(t.salesStartAt) : NaN));
  if (starts.some((v) => Number.isNaN(v) || v <= now)) return null;
  const soonest = Math.min(...starts);
  return `Sales open ${formatDayMonth(new Date(soonest).toISOString(), timeZone)}`;
}

/** Second line of the checkout bar: "2 tickets · incl. €3.50 fee" (no fee mention when there is none). */
export function feeIncludedLine(quantity: number, feeAmount: number, currencyCode: string): string {
  const tickets = quantity === 1 ? "1 ticket" : `${quantity} tickets`;
  return feeAmount > 0 ? `${tickets} · incl. ${formatAmount(feeAmount, currencyCode)} fee` : tickets;
}

export interface RefundOutlook {
  /** Whether to offer the "Request a refund" button. */
  canAsk: boolean;
  note: string;
}

/**
 * What a buyer can expect from a refund on this event: automatic when it was
 * cancelled, closed by policy or window, otherwise open (the backend still
 * judges each request). Null when the policy isn't known (the button stays).
 */
export function refundOutlook(
  summary: TicketSummary | null | undefined,
  timeZone: string,
  eventCancelled: boolean,
  now: number = Date.now(),
): RefundOutlook | null {
  if (eventCancelled) {
    return {
      canAsk: false,
      note: "This event was cancelled. Your refund is processed automatically, fees included. You don't need to ask.",
    };
  }
  if (!summary) return null;
  if (summary.refundPolicy === "NO_REFUNDS") {
    return { canAsk: false, note: "This event doesn't offer refunds." };
  }
  if (summary.refundUntil && Date.parse(summary.refundUntil) <= now) {
    return { canAsk: false, note: "The refund window for this event has closed." };
  }
  return { canAsk: true, note: `${refundLine(summary, timeZone, now)}.` };
}
