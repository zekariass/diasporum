import assert from "node:assert/strict";
import { test } from "node:test";
import { canPrintLabel, canRemoveParcel, needsLabel } from "./orders.ts";
import { arrival, labelProblem, newParcel, offeredRates, packLines, parcelInput, parcelSize } from "./parcels.ts";
import type { LabelRate, OrderItem, Shipment, ShippingProfile } from "./types.ts";

const pack = { weightGrams: 500, lengthMm: 300, widthMm: 205, heightMm: 100, labelAvailable: false };
const item = (id: string, quantity: number) => ({ id, quantity, cancelledQuantity: 0, productName: `Product ${id}` }) as OrderItem;
const shipment = (more: Partial<Shipment>) => ({ id: "s", providerKey: "SHIPPO", status: "LABEL_PENDING", items: [], packages: [pack], ...more }) as Shipment;
const order = { items: [item("a", 3), item("b", 1)], shipments: [shipment({ items: [{ orderItemId: "a", quantity: 2 }, { orderItemId: "b", quantity: 1 }] })] };
const name = (i: OrderItem) => i.productName;

test("a parcel can take what no other parcel has", () => {
  assert.deepEqual(packLines(order, null, name), [{ id: "a", name: "Product a", quantity: 1 }]);
  assert.deepEqual(packLines(order, "s", name).map((l) => l.quantity), [3, 1]);
});

test("a parcel starts with everything and the usual size", () => {
  const usual = { defaultWeightGrams: 1250, defaultLengthMm: null, defaultWidthMm: null, defaultHeightMm: null } as ShippingProfile;
  assert.deepEqual(newParcel(packLines(order, null, name), null, usual), { weight: "1.25", length: "", width: "", height: "", items: { a: 1 } });
  // One that is changed keeps what it was.
  assert.deepEqual(newParcel(packLines(order, "s", name), order.shipments[0], usual), { weight: "0.5", length: "30", width: "20.5", height: "10", items: { a: 2, b: 1 } });
});

test("a parcel needs something in it, a weight and sizes", () => {
  const lines = packLines(order, "s", name);
  const draft = { weight: "0.5", length: "30", width: "20,5", height: "10", items: { a: 2, b: 0 } };
  assert.deepEqual(parcelInput(draft, lines), { ok: true, input: { items: [{ orderItemId: "a", quantity: 2 }], packages: [{ weightGrams: 500, lengthMm: 300, widthMm: 205, heightMm: 100 }] } });
  for (const wrong of [{ weight: "" }, { weight: "0" }, { length: "x" }, { height: "" }, { items: { a: 0 } }, { items: { a: 4 } }, { items: { a: -1 } }, { items: { a: 1.5 } }, { items: { c: 1 } }, { items: null }]) {
    assert.equal(parcelInput({ ...draft, ...wrong }, lines).ok, false, JSON.stringify(wrong));
  }
  assert.equal(parcelInput(null, lines).ok, false);
  assert.equal(parcelSize(order.shipments[0]), "0.5 kg, 30 × 20.5 × 10 cm");
});

test("prices are in the order's currency, cheapest first, each service once", () => {
  const rate = (carrierName: string, amountMinor: number, currencyCode = "GBP"): LabelRate =>
    ({ rateId: `${carrierName}${amountMinor}`, carrierName, serviceName: "Standard", amount: { amountMinor, currencyCode, exponent: 2 }, estimatedDays: 2 });
  assert.deepEqual(offeredRates([rate("B", 700), rate("A", 500), rate("B", 600), rate("C", 100, "USD")], "GBP").map((r) => r.rateId), ["A500", "B600"]);
  assert.equal(arrival(rate("A", 1)), "Takes about 2 days");
  assert.equal(arrival({ ...rate("A", 1), estimatedDays: null }), "No delivery time given");
});

test("a parcel shows the steps it is ready for", () => {
  const ready = shipment({ status: "LABEL_CREATED", packages: [{ ...pack, labelAvailable: true }] });
  assert.deepEqual([needsLabel(shipment({})), canRemoveParcel(shipment({})), canPrintLabel(shipment({}))], [true, true, false]);
  assert.deepEqual([needsLabel(ready), canRemoveParcel(ready), canPrintLabel(ready)], [false, false, true]);
  assert.equal(canRemoveParcel(shipment({ providerKey: "MANUAL", status: "READY_TO_DISPATCH" })), true);
  assert.equal(canPrintLabel({ ...ready, status: "DELIVERED" }), false);
});

test("a refused label says why", () => {
  assert.match(labelProblem("LABEL_PURCHASE_FAILED:Recipient phone is required"), /paid nothing\. The delivery company says: Recipient phone is required/);
  assert.match(labelProblem("LABEL_PURCHASE_FAILED:Shippo answered 400 to the label purchase"), /Try another one/);
  assert.match(labelProblem("LABEL_RATE_NOT_OFFERED"), /prices have changed/);
  assert.doesNotMatch(labelProblem("SHIPPING_PROVIDER_UNAVAILABLE"), /another kind/);
});
