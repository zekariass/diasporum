import type { SellerOrderDetail, Shipment } from "./types.ts";

/** Order rules shown on the page; the backend checks them again (SellerOrderService). */

/** A parcel in one of these states won't arrive, so its items still have to be sent. */
const UNDELIVERABLE = new Set(["CANCELLED", "FAILED", "RETURNED_TO_SENDER", "LOST"]);

export function linesToSend(order: Pick<SellerOrderDetail, "items" | "shipments">): { orderItemId: string; quantity: number }[] {
  const live = order.shipments.filter((s) => !UNDELIVERABLE.has(s.status));
  return order.items
    .map((item) => {
      const covered = live.flatMap((s) => s.items).filter((l) => l.orderItemId === item.id).reduce((n, l) => n + l.quantity, 0);
      return { orderItemId: item.id, quantity: item.quantity - item.cancelledQuantity - covered };
    })
    .filter((line) => line.quantity > 0);
}

/** A parcel that is packed but not marked as sent yet. */
export function canMarkSent(shipment: Pick<Shipment, "status">): boolean {
  return shipment.status === "READY_TO_DISPATCH" || shipment.status === "LABEL_CREATED";
}

/** A parcel whose price still has to be chosen. */
export const needsLabel = (shipment: Pick<Shipment, "status" | "providerKey">) => shipment.providerKey === "SHIPPO" && shipment.status === "LABEL_PENDING";

/** A label can be printed again until the parcel is on its way for good. */
export const canPrintLabel = (shipment: Pick<Shipment, "status" | "packages">) =>
  (shipment.status === "LABEL_CREATED" || shipment.status === "IN_TRANSIT") && shipment.packages.some((p) => p.labelAvailable);

/** Not handed over and without a label: its items can go into another parcel. */
export const canRemoveParcel = (shipment: Pick<Shipment, "status" | "packages">) =>
  (shipment.status === "LABEL_PENDING" || shipment.status === "READY_TO_DISPATCH") && !shipment.packages.some((p) => p.labelAvailable);

const WAITING = new Set(["PLACED", "ACCEPTED", "PROCESSING", "PARTIALLY_DISPATCHED"]);

export function sendBy(
  order: { status: string; shipBy: string | null; refundStatus: string | null },
  now: Date,
): { at: string; late: boolean } | null {
  if (!order.shipBy || !WAITING.has(order.status) || order.refundStatus === "REFUNDED") return null;
  return { at: order.shipBy, late: new Date(order.shipBy).getTime() <= now.getTime() };
}
