/**
 * Shipment and delivery rules shared by the buyer and seller order screens. They mirror
 * SellerOrderService: a FAILED, RETURNED_TO_SENDER or LOST parcel never counts as shipped or
 * delivered (its items can be shipped again), and a delivery the seller reports on an untracked
 * parcel leaves the order DISPATCHED until the buyer confirms receipt.
 */
import type { Shipment, SellerOrderDetail } from "../types/shop-types";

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
 * Items still to ship: ordered quantity minus what shipments that can still arrive cover. Derived
 * from the shipments (the item's own `shippedQuantity` also counts failed, returned and lost parcels),
 * so items from a failed parcel can be sent again.
 */
export function remainingShipmentLines(
  order: Pick<SellerOrderDetail, "items"> & { shipments?: readonly Shipment[] },
): { orderItemId: string; quantity: number }[] {
  const live = (order.shipments ?? []).filter((s) => !isUndeliverableShipment(s.status));
  return order.items
    .map((item) => {
      const shipped = order.shipments
        ? live.reduce((sum, s) => sum + s.items
          .filter((line) => line.orderItemId === item.id)
          .reduce((n, line) => n + line.quantity, 0), 0)
        : (item.shippedQuantity ?? 0);
      return { orderItemId: item.id, quantity: item.quantity - shipped };
    })
    .filter((line) => line.quantity > 0);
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
