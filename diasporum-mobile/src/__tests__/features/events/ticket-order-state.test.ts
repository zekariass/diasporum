/**
 * Order/ticket state mapping and display rules. Money is never computed —
 * only the selection/formatting of server amounts is tested here.
 */
import type {
  IssuedTicket,
  TicketOrder,
  TicketType,
} from "@/features/events/types/ticket-types";
import {
  allUnavailable,
  availability,
  canCancelOrder,
  canRequestRefund,
  feeNote,
  formatCountdown,
  groupTicketsByEvent,
  isAwaitingPayment,
  maxSelectable,
  orderStatusLabel,
  orderStatusTone,
  priceSummary,
  remainingSeconds,
  ticketStatusLabel,
  ticketStatusTone,
} from "@/features/events/utils/ticket-order-state";

const NOW = Date.parse("2030-01-01T12:00:00Z");

function type(overrides: Partial<TicketType> = {}): TicketType {
  return {
    id: "type-1",
    eventId: "event-1",
    name: "GA",
    description: null,
    priceAmount: 20,
    currencyCode: "EUR",
    quantityTotal: 100,
    quantitySold: 0,
    quantityReserved: 0,
    quantityAvailable: 100,
    maxPerOrder: 6,
    salesStartAt: null,
    salesEndAt: null,
    sortOrder: 0,
    active: true,
    ...overrides,
  };
}

function ticket(overrides: Partial<IssuedTicket> = {}): IssuedTicket {
  return {
    id: "t-1",
    eventId: "event-1",
    eventTitle: "Coffee night",
    eventStartsAt: "2030-02-01T18:00:00Z",
    ticketTypeId: "type-1",
    ticketTypeName: "GA",
    ticketCode: "TK-ABC",
    qrPayload: "payload",
    status: "VALID",
    checkedInAt: null,
    holderName: null,
    orderId: "o-1",
    ...overrides,
  };
}

describe("order status mapping", () => {
  it.each([
    ["RESERVED", "Awaiting checkout", "warning", true, true],
    ["PAYMENT_PENDING", "Awaiting payment", "warning", true, true],
    ["PENDING", "Pending", "warning", true, false],
    ["PAID", "Paid", "success", false, false],
    ["CANCELLED", "Cancelled", "neutral", false, false],
    ["EXPIRED", "Expired", "neutral", false, false],
    ["REFUND_REQUESTED", "Refund requested", "info", false, false],
    ["PARTIALLY_REFUNDED", "Partially refunded", "info", false, false],
    ["REFUNDED", "Refunded", "neutral", false, false],
  ])("%s → %s / %s", (status, label, tone, awaiting, cancellable) => {
    expect(orderStatusLabel(status)).toBe(label);
    expect(orderStatusTone(status)).toBe(tone);
    expect(isAwaitingPayment(status)).toBe(awaiting);
    expect(canCancelOrder(status)).toBe(cancellable);
  });

  it("passes unknown statuses through without crashing", () => {
    expect(orderStatusLabel("SOMETHING_NEW")).toBe("SOMETHING_NEW");
    expect(orderStatusTone("SOMETHING_NEW")).toBe("neutral");
  });

  it("allows refund requests only on paid orders with a valid ticket", () => {
    const base = { tickets: null } as Pick<TicketOrder, "status" | "tickets">;
    expect(canRequestRefund({ ...base, status: "PAID" })).toBe(true);
    expect(canRequestRefund({ ...base, status: "PARTIALLY_REFUNDED" })).toBe(true);
    expect(canRequestRefund({ ...base, status: "PAYMENT_PENDING" })).toBe(false);
    expect(canRequestRefund({ ...base, status: "REFUNDED" })).toBe(false);
    expect(
      canRequestRefund({ status: "PAID", tickets: [ticket({ status: "CHECKED_IN" })] }),
    ).toBe(false);
    expect(
      canRequestRefund({
        status: "PAID",
        tickets: [ticket({ status: "REFUNDED" }), ticket({ id: "t-2", status: "VALID" })],
      }),
    ).toBe(true);
  });
});

describe("ticket status mapping", () => {
  it.each([
    ["VALID", "Valid", "success"],
    ["CHECKED_IN", "Checked in", "info"],
    ["REFUNDED", "Refunded", "neutral"],
    ["CANCELLED", "Cancelled", "neutral"],
    ["EXPIRED", "Expired", "neutral"],
    ["TRANSFERRED", "Transferred", "neutral"],
  ])("%s → %s / %s", (status, label, tone) => {
    expect(ticketStatusLabel(status)).toBe(label);
    expect(ticketStatusTone(status)).toBe(tone);
  });
});

describe("countdown", () => {
  it("counts whole seconds to expiry and never goes negative", () => {
    expect(remainingSeconds("2030-01-01T12:15:00Z", NOW)).toBe(900);
    expect(remainingSeconds("2030-01-01T12:00:00.900Z", NOW)).toBe(0);
    expect(remainingSeconds("2030-01-01T11:00:00Z", NOW)).toBe(0);
    expect(remainingSeconds(null, NOW)).toBe(0);
    expect(remainingSeconds("not-a-date", NOW)).toBe(0);
  });

  it("formats mm:ss and h:mm:ss", () => {
    expect(formatCountdown(0)).toBe("00:00");
    expect(formatCountdown(65)).toBe("01:05");
    expect(formatCountdown(899)).toBe("14:59");
    expect(formatCountdown(3725)).toBe("1:02:05");
    expect(formatCountdown(-5)).toBe("00:00");
  });
});

describe("price summary", () => {
  it("is null when nothing is on sale (non-ticketed event)", () => {
    expect(priceSummary([])).toBeNull();
    expect(priceSummary([type({ active: false })])).toBeNull();
  });

  it("is Free when every active type is free", () => {
    expect(priceSummary([type({ priceAmount: 0 }), type({ id: "b", priceAmount: 0 })])).toBe("Free");
  });

  it("shows the single price or the lowest with From", () => {
    expect(priceSummary([type({ priceAmount: 20 })])).toBe("€20.00");
    expect(
      priceSummary([type({ priceAmount: 35 }), type({ id: "b", priceAmount: 12.5 })]),
    ).toBe("From €12.50");
    expect(
      priceSummary([type({ priceAmount: 0 }), type({ id: "b", priceAmount: 10 })]),
    ).toBe("Free – €10.00");
  });
});

describe("availability", () => {
  it("checks the sales window before stock", () => {
    expect(availability(type({ salesStartAt: "2030-01-02T00:00:00Z" }), NOW).kind).toBe(
      "not-started",
    );
    expect(availability(type({ salesEndAt: "2030-01-01T11:59:59Z" }), NOW).kind).toBe("ended");
    expect(availability(type({ quantityAvailable: 0 }), NOW)).toEqual({
      kind: "sold-out",
      label: "Sold out",
    });
  });

  it("labels low stock with the remaining count", () => {
    expect(availability(type({ quantityAvailable: 3 }), NOW).label).toBe("3 left");
    expect(availability(type({ quantityAvailable: 50 }), NOW).label).toBe("Available");
  });

  it("caps the stepper at min(maxPerOrder, quantityAvailable)", () => {
    expect(maxSelectable(type({ maxPerOrder: 6, quantityAvailable: 2 }))).toBe(2);
    expect(maxSelectable(type({ maxPerOrder: 4, quantityAvailable: 90 }))).toBe(4);
    expect(maxSelectable(type({ quantityAvailable: 0 }))).toBe(0);
  });

  it("reports when every type is unavailable", () => {
    expect(allUnavailable([type({ quantityAvailable: 0 })], NOW)).toBe(true);
    expect(allUnavailable([type({ quantityAvailable: 0 }), type({ id: "b" })], NOW)).toBe(false);
  });
});

describe("wallet grouping and fee note", () => {
  it("groups tickets by event preserving server order", () => {
    const groups = groupTicketsByEvent([
      ticket({ id: "a", eventId: "e1", eventTitle: "One" }),
      ticket({ id: "b", eventId: "e2", eventTitle: "Two" }),
      ticket({ id: "c", eventId: "e1", eventTitle: "One" }),
    ]);
    expect(groups.map((g) => g.eventId)).toEqual(["e1", "e2"]);
    expect(groups[0].data.map((t) => t.id)).toEqual(["a", "c"]);
  });

  it("explains who pays the service fee", () => {
    expect(feeNote("BUYER_PAYS")).toMatch(/paid by you/);
    expect(feeNote("ORGANISER_ABSORBS")).toMatch(/organiser/);
    expect(feeNote(null)).toBeNull();
  });
});
