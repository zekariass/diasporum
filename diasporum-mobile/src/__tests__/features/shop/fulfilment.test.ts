import {
  awaitsBuyerConfirmation,
  buyerCancelMessage,
  buyerLateNote,
  canCancelShipment,
  formatShipByDate,
  hasUndispatchedItems,
  refundBadge,
  shipByNote,
  undispatchedUnits,
  isFailedShipment,
  isUndeliverableShipment,
  remainingShipmentLines,
  sellerShipmentProblem,
  buyerShipmentProblem,
} from "@/features/shop/utils/fulfilment";

const line = (orderItemId: string, quantity: number) => ({ orderItemId, productName: "x", quantity });
const shipment = (status: string, items: ReturnType<typeof line>[], providerKey: string | null = null) =>
  ({ id: status, status, items, providerKey }) as never;

describe("remaining shipment lines", () => {
  const items = [
    { id: "a", quantity: 2, shippedQuantity: 2 },
    { id: "b", quantity: 1, shippedQuantity: 1 },
  ] as never;

  it("gives items back when their parcel failed, was lost or returned (shippedQuantity still counts them)", () => {
    const shipments = [shipment("FAILED", [line("a", 2)]), shipment("IN_TRANSIT", [line("b", 1)])];
    expect(remainingShipmentLines({ items, shipments })).toEqual([{ orderItemId: "a", quantity: 2 }]);
    expect(remainingShipmentLines({ items, shipments: [shipment("LOST", [line("a", 2)]), shipment("RETURNED_TO_SENDER", [line("b", 1)])] }))
      .toEqual([{ orderItemId: "a", quantity: 2 }, { orderItemId: "b", quantity: 1 }]);
  });

  it("takes cancelled units off the shippable quantity and keeps label-pending parcels as taken", () => {
    const withCancelled = [
      { id: "a", quantity: 3, shippedQuantity: 0, cancelledQuantity: 1 },
      { id: "b", quantity: 2, shippedQuantity: 0, cancelledQuantity: 2 },
    ] as never;
    expect(remainingShipmentLines({ items: withCancelled, shipments: [] }))
      .toEqual([{ orderItemId: "a", quantity: 2 }]);
    // The backend's shippedQuantity leaves label-pending parcels out, but they still hold their items.
    expect(remainingShipmentLines({ items: withCancelled, shipments: [shipment("LABEL_PENDING", [line("a", 2)])] }))
      .toEqual([]);
    expect(remainingShipmentLines({ items: withCancelled, shipments: [shipment("CANCELLED", [line("a", 2)])] }))
      .toEqual([{ orderItemId: "a", quantity: 2 }]);
    // Without shipments it trusts shippedQuantity and cancelledQuantity.
    expect(remainingShipmentLines({ items: [{ id: "a", quantity: 3, shippedQuantity: 1, cancelledQuantity: 1 }] as never }))
      .toEqual([{ orderItemId: "a", quantity: 1 }]);
  });

  it("counts partial shipments and falls back to shippedQuantity without shipments", () => {
    expect(remainingShipmentLines({ items, shipments: [shipment("DELIVERED", [line("a", 1)])] }))
      .toEqual([{ orderItemId: "a", quantity: 1 }, { orderItemId: "b", quantity: 1 }]);
    expect(remainingShipmentLines({ items })).toEqual([]);
  });
});

describe("delivery states", () => {
  it("treats failed, returned, lost and cancelled parcels as undeliverable", () => {
    for (const s of ["FAILED", "RETURNED_TO_SENDER", "LOST", "CANCELLED"]) expect(isUndeliverableShipment(s)).toBe(true);
    for (const s of ["IN_TRANSIT", "DELIVERED", "LABEL_CREATED"]) expect(isUndeliverableShipment(s)).toBe(false);
    expect(isFailedShipment("CANCELLED")).toBe(false);
    expect(isFailedShipment("LOST")).toBe(true);
  });

  it("waits for the buyer only after a seller-reported delivery on a dispatched order", () => {
    expect(awaitsBuyerConfirmation("DISPATCHED", [shipment("DELIVERED", [], "MANUAL")])).toBe(true);
    expect(awaitsBuyerConfirmation("DISPATCHED", [shipment("IN_TRANSIT", [], "MANUAL")])).toBe(false);
    expect(awaitsBuyerConfirmation("DISPATCHED", [shipment("DELIVERED", [], "SHIPPO")])).toBe(false);
    expect(awaitsBuyerConfirmation("DELIVERED", [shipment("DELIVERED", [], "MANUAL")])).toBe(false);
  });

  it("explains problem parcels to each side", () => {
    expect(sellerShipmentProblem("FAILED")).toMatch(/shipped again/);
    expect(buyerShipmentProblem("LOST")).toMatch(/send it again/);
    expect(sellerShipmentProblem("IN_TRANSIT")).toBeNull();
  });
});

describe("undispatched units", () => {
  it("excludes shipped and cancelled units", () => {
    expect(undispatchedUnits({ quantity: 4, shippedQuantity: 1, cancelledQuantity: 1 })).toBe(2);
    expect(undispatchedUnits({ quantity: 2, shippedQuantity: 0, cancelledQuantity: 2 })).toBe(0);
    expect(hasUndispatchedItems([{ quantity: 2, shippedQuantity: 2, cancelledQuantity: 0 }])).toBe(false);
    expect(hasUndispatchedItems([{ quantity: 2, shippedQuantity: 2, cancelledQuantity: 0 },
      { quantity: 1, shippedQuantity: 0, cancelledQuantity: 0 }])).toBe(true);
  });
});

describe("ship-by", () => {
  const now = new Date(2026, 11, 15, 12);
  const at = (day: number, month = 11, year = 2026) => new Date(year, month, day, 12).toISOString();

  it("formats the date, adding the year when it is not this one", () => {
    expect(formatShipByDate(at(20), now)).toBe("20 Dec");
    expect(formatShipByDate(at(3, 0, 2027), now)).toBe("3 Jan 2027");
    expect(formatShipByDate("nonsense", now)).toBe("");
  });

  it("flags an overdue deadline and hides it once nothing is left to ship", () => {
    expect(shipByNote(at(20), "PROCESSING", undefined, now)).toEqual({ text: "Ship by 20 Dec", overdue: false });
    expect(shipByNote(at(12), "PLACED", true, now)).toEqual({ text: "Ship by 12 Dec (overdue)", overdue: true });
    expect(shipByNote(at(12), "PLACED", false, now)).toBeNull();
    expect(shipByNote(at(12), "DISPATCHED", undefined, now)).toBeNull();
    expect(shipByNote(at(12), "CANCELLED", undefined, now)).toBeNull();
    expect(shipByNote(null, "PLACED", undefined, now)).toBeNull();
  });

  it("words the buyer's late-order note and confirm dialog", () => {
    expect(buyerLateNote(at(12), now)).toBe("The seller hasn't shipped these items by 12 Dec. You can cancel them and get a refund.");
    expect(buyerLateNote(null, now)).toMatch(/in time/);
    expect(buyerCancelMessage("Tsion Crafts")).toMatch(/Tsion Crafts hasn't shipped.*refunded to you.*already on its way isn't affected/);
  });
});

describe("refund badge", () => {
  it("comes from refundStatus only", () => {
    expect(refundBadge("PARTIALLY_REFUNDED")).toBe("PARTIALLY_REFUNDED");
    expect(refundBadge("REFUNDED")).toBe("REFUNDED");
    expect(refundBadge("NONE")).toBeNull();
    expect(refundBadge(undefined)).toBeNull();
  });
});

describe("cancelling a shipment", () => {
  it("is offered only for shipments without a label", () => {
    expect(canCancelShipment({ status: "LABEL_PENDING", packages: [] })).toBe(true);
    expect(canCancelShipment({ status: "READY_TO_DISPATCH", packages: [] })).toBe(true);
    expect(canCancelShipment({ status: "LABEL_CREATED", packages: [] })).toBe(false);
    expect(canCancelShipment({ status: "IN_TRANSIT", packages: [] })).toBe(false);
    expect(canCancelShipment({ status: "CANCELLED", packages: [] })).toBe(false);
    expect(canCancelShipment({ status: "LABEL_PENDING", packages: [{ labelAvailable: true }] as never })).toBe(false);
  });
});
