/**
 * "Mark shipped (manual)" → the backend's EXTERNAL shipment. `SellerOrderService.createShipment`
 * requires a carrier name (CARRIER_NAME_REQUIRED) but treats the tracking number as optional: a
 * seller handing parcels to a local courier may not have one.
 */
import type { ShipmentInput, ShipmentLineInput } from "../types/shop-types";

export function manualShipmentInput(
  carrier: string,
  tracking: string,
  items: ShipmentLineInput[],
): { input: ShipmentInput } | { error: string } {
  const carrierName = carrier.trim();
  if (!carrierName) return { error: "Enter the carrier or courier handling this parcel." };
  return {
    input: {
      mode: "EXTERNAL",
      items,
      packages: [],
      carrierName,
      trackingNumber: tracking.trim() || null,
    },
  };
}
