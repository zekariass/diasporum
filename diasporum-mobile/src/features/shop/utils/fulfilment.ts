/**
 * Shipment and delivery rules shared by the buyer and seller order screens. They mirror
 * SellerOrderService: a FAILED, RETURNED_TO_SENDER or LOST parcel never counts as shipped or
 * delivered (its items can be shipped again), and a delivery the seller reports on an untracked
 * parcel leaves the order DISPATCHED until the buyer confirms receipt.
 */
import type { OrderItemView, Shipment, SellerOrderDetail } from "../types/shop-types";

/** Shipment states in which the parcel will not reach the buyer. */
const UNDELIVERABLE = new Set(["CANCELLED", "FAILED", "RETURNED_TO_SENDER", "LOST"]);

export function isUndeliverableShipment(status: string): boolean {
  return UNDELIVERABLE.has(status);
}

/** A parcel that went wrong in transit (as opposed to a cancelled one). */
export function isFailedShipment(status: string): boolean {
  return status === "FAILED" || status === "RETURNED_TO_SENDER" || status === "LOST";
}

/**
 * Items still to ship: ordered quantity minus cancelled units minus what shipments that can still
 * arrive cover. The backend refuses a shipment that exceeds this, and it counts a label-pending shipment
 * as taking its items (until the label is bought or the shipment is cancelled), so the shipments are the
 * source of truth here; the item's own `shippedQuantity` only counts dispatched shipments (not label-pending
 * ones) and is just the fallback when the shipments are not loaded.
 */
export function remainingShipmentLines(
  order: Pick<SellerOrderDetail, "items"> & { shipments?: readonly Shipment[] },
): { orderItemId: string; quantity: number }[] {
  const live = (order.shipments ?? []).filter((s) => !isUndeliverableShipment(s.status));
  return order.items
    .map((item) => {
      const covered = order.shipments
        ? live.reduce((sum, s) => sum + s.items
          .filter((line) => line.orderItemId === item.id)
          .reduce((n, line) => n + line.quantity, 0), 0)
        : (item.shippedQuantity ?? 0);
      return { orderItemId: item.id, quantity: item.quantity - (item.cancelledQuantity ?? 0) - covered };
    })
    .filter((line) => line.quantity > 0);
}

/** Units of an item the seller still has to dispatch (ordered, not cancelled, not in a dispatched shipment). */
export function undispatchedUnits(item: Pick<OrderItemView, "quantity" | "shippedQuantity" | "cancelledQuantity">): number {
  return Math.max(0, item.quantity - (item.cancelledQuantity ?? 0) - (item.shippedQuantity ?? 0));
}

/** The order still waits on the seller to dispatch something. */
export function hasUndispatchedItems(items: readonly Pick<OrderItemView, "quantity" | "shippedQuantity" | "cancelledQuantity">[]): boolean {
  return items.some((item) => undispatchedUnits(item) > 0);
}

/** Seller-order states in which items may still be undispatched (mirrors FulfilmentService.OPEN). */
const SHIPPABLE_STATUSES = new Set(["PLACED", "ACCEPTED", "PROCESSING", "PARTIALLY_DISPATCHED"]);

export function isAwaitingDispatch(status: string): boolean {
  return SHIPPABLE_STATUSES.has(status);
}

// ------------------------------------------------------------------ ship-by

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "20 Dec" in the device's time zone (the year is added when it is not the current one). */
export function formatShipByDate(shipBy: string, now: Date = new Date()): string {
  const date = new Date(shipBy);
  if (Number.isNaN(date.getTime())) return "";
  const base = `${date.getDate()} ${MONTHS[date.getMonth()]}`;
  return date.getFullYear() === now.getFullYear() ? base : `${base} ${date.getFullYear()}`;
}

export interface ShipByNote {
  text: string;
  /** The ship-by date has passed while something is still unshipped. */
  overdue: boolean;
}

/**
 * "Ship by 20 Dec" for an order that is still waiting on dispatch, or null when there is nothing to
 * show (no deadline, or nothing left to ship). `unshipped` is false when every item is dispatched or
 * cancelled; pass undefined when the items are not known (list rows) and the status decides.
 */
export function shipByNote(
  shipBy: string | null | undefined,
  status: string,
  unshipped: boolean | undefined = undefined,
  now: Date = new Date(),
): ShipByNote | null {
  if (!shipBy || !isAwaitingDispatch(status) || unshipped === false) return null;
  const when = formatShipByDate(shipBy, now);
  if (!when) return null;
  const overdue = new Date(shipBy).getTime() <= now.getTime();
  return { text: overdue ? `Ship by ${when} (overdue)` : `Ship by ${when}`, overdue };
}

export const BUYER_CANCEL_LABEL = "Cancel and get a refund";
export const BUYER_CANCEL_TITLE = "Cancel and get a refund";

/** Confirm-dialog body for cancelling what the seller never shipped. */
export function buyerCancelMessage(shopName: string): string {
  return `${shopName} hasn't shipped these items by the ship-by date. The items that haven't been shipped will be cancelled and refunded to you. Anything already on its way isn't affected.`;
}

/** Buyer-facing note shown with the cancel action. */
export function buyerLateNote(shipBy: string | null | undefined, now: Date = new Date()): string {
  const when = shipBy ? formatShipByDate(shipBy, now) : "";
  return when
    ? `The seller hasn't shipped these items by ${when}. You can cancel them and get a refund.`
    : "The seller hasn't shipped these items in time. You can cancel them and get a refund.";
}

// ------------------------------------------------------------------ refund state

/**
 * The refund pill to show next to a seller order's status, from `refundStatus` (the fulfilment status
 * never carries refund state any more; if an old PARTIALLY_REFUNDED / REFUNDED status ever arrives, the
 * status pill still renders it). Null when nothing was refunded.
 */
export function refundBadge(refundStatus: string | null | undefined): "PARTIALLY_REFUNDED" | "REFUNDED" | null {
  return refundStatus === "PARTIALLY_REFUNDED" || refundStatus === "REFUNDED" ? refundStatus : null;
}

// ------------------------------------------------------------------ shipment cancel

/**
 * A seller can cancel a shipment that has no label yet: LABEL_PENDING (a SHIPPO shipment waiting for a
 * label, e.g. after an abandoned rate lookup) or READY_TO_DISPATCH (a seller-managed one not handed over).
 * A purchased label (LABEL_CREATED) has to be voided first.
 */
export function canCancelShipment(shipment: Pick<Shipment, "status" | "packages">): boolean {
  if (shipment.status !== "LABEL_PENDING" && shipment.status !== "READY_TO_DISPATCH") return false;
  return !(shipment.packages ?? []).some((p) => p.labelAvailable);
}

/** The seller reported delivery of an untracked parcel; the order waits for the buyer to confirm. */
export function awaitsBuyerConfirmation(
  orderStatus: string,
  shipments: readonly Pick<Shipment, "status" | "providerKey">[],
): boolean {
  return orderStatus === "DISPATCHED"
    && shipments.some((s) => s.status === "DELIVERED" && s.providerKey !== "SHIPPO");
}

export const SELLER_WAITING_NOTE = "Waiting for the buyer to confirm delivery";
export const SELLER_WAITING_DETAIL =
  "You reported this order as delivered. It's completed once the buyer confirms they received it, or automatically after a few days.";
export const BUYER_CONFIRM_NOTE =
  "The seller says your order was delivered. Please confirm once you have received it.";

const SELLER_PROBLEM: Record<string, string> = {
  FAILED: "Delivery failed. These items can be shipped again.",
  RETURNED_TO_SENDER: "This parcel is being returned to you. These items can be shipped again.",
  LOST: "This parcel was lost. These items can be shipped again.",
};

const BUYER_PROBLEM: Record<string, string> = {
  FAILED: "Delivery of this parcel failed. The seller can send it again.",
  RETURNED_TO_SENDER: "This parcel was returned to the seller. They can send it again.",
  LOST: "This parcel was lost in transit. The seller can send it again.",
};

export function sellerShipmentProblem(status: string): string | null {
  return SELLER_PROBLEM[status] ?? null;
}

export function buyerShipmentProblem(status: string): string | null {
  return BUYER_PROBLEM[status] ?? null;
}
