import {
  awaitsBuyerConfirmation,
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
