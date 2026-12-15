/**
 * Pure rules behind the event detail: which phase an event is in, what the
 * action bar offers for it, links, and the ticket / refund wording.
 */
import { rsvpBarState } from "@/features/events/utils/event-detail-state";
import { mapsUrl, safeWebUrl, shortUrl } from "@/features/events/utils/event-links";
import {
  closedOrderMessage,
  eventPhase,
  feeIncludedLine,
  isTicketLive,
  orderStatusNote,
  refundOutlook,
  salesOpenLabel,
  splitWalletGroups,
  ticketStatusNote,
  type TicketGroup,
} from "@/features/events/utils/ticket-order-state";
import type { TicketSummary } from "@/features/events/types/event-types";
import type { IssuedTicket, TicketType } from "@/features/events/types/ticket-types";

const NOW = Date.parse("2030-06-01T12:00:00Z");
const hours = (h: number) => new Date(NOW + h * 3600_000).toISOString();

describe("eventPhase", () => {
  const base = { status: "PUBLISHED", cancelledAt: null, startsAt: hours(48), endsAt: null };

  it("tells upcoming, started, ended, cancelled and draft apart", () => {
    expect(eventPhase(base, NOW)).toBe("upcoming");
    expect(eventPhase({ ...base, startsAt: hours(-1) }, NOW)).toBe("started");
    expect(eventPhase({ ...base, startsAt: hours(-10) }, NOW)).toBe("ended");
    expect(eventPhase({ ...base, startsAt: hours(-5), endsAt: hours(2) }, NOW)).toBe("started");
    expect(eventPhase({ ...base, startsAt: hours(-5), endsAt: hours(-1) }, NOW)).toBe("ended");
    expect(eventPhase({ ...base, cancelledAt: hours(-2) }, NOW)).toBe("cancelled");
    expect(eventPhase({ ...base, status: "DRAFT" }, NOW)).toBe("draft");
  });

  it("lets a cancelled event stay cancelled even after it would have ended", () => {
    expect(eventPhase({ ...base, startsAt: hours(-100), cancelledAt: hours(-200) }, NOW)).toBe("cancelled");
  });
});

describe("rsvpBarState", () => {
  const open = { phase: "upcoming" as const, myRsvp: null, full: false, spotsLeft: 12 };

  it("offers Going and Interested while spots are left", () => {
    const r = rsvpBarState(open);
    expect(r.primary).toEqual({ label: "Going", target: "GOING", tone: "brand" });
    expect(r.interested).toEqual({ selected: false });
    expect(r.detail).toBe("12 spots left");
  });

  it("offers the waitlist when the event is full", () => {
    const r = rsvpBarState({ ...open, full: true, spotsLeft: 0 });
    expect(r.primary?.label).toBe("Join waitlist");
    expect(r.primary?.target).toBe("GOING");
  });

  it("shows a going guest how to step out and a waitlisted one how to leave", () => {
    expect(rsvpBarState({ ...open, myRsvp: "GOING" })).toMatchObject({
      headline: "You're going",
      primary: { label: "Can't go", target: "NOT_GOING" },
      tone: "success",
    });
    expect(rsvpBarState({ ...open, myRsvp: "WAITLISTED", full: true, spotsLeft: 0 })).toMatchObject({
      headline: "You're on the waitlist",
      primary: { label: "Leave waitlist", target: "REMOVE" },
    });
  });

  it("marks Interested as selected", () => {
    expect(rsvpBarState({ ...open, myRsvp: "INTERESTED" }).interested).toEqual({ selected: true });
  });

  it("offers nothing once the event is over, cancelled, a draft or under way", () => {
    for (const phase of ["ended", "cancelled", "draft", "started"] as const) {
      const r = rsvpBarState({ ...open, phase });
      expect(r.primary).toBeNull();
      expect(r.interested).toBeNull();
    }
    expect(rsvpBarState({ ...open, phase: "started", myRsvp: "GOING" }).headline).toBe("You're going");
  });
});

describe("event links", () => {
  it("only opens plain web links", () => {
    expect(safeWebUrl("https://meet.example.com/abc")).toBe("https://meet.example.com/abc");
    expect(safeWebUrl("  http://x.org ")).toBe("http://x.org");
    expect(safeWebUrl("javascript:alert(1)")).toBeNull();
    expect(safeWebUrl("file:///etc/passwd")).toBeNull();
    expect(safeWebUrl("https://a b")).toBeNull();
    expect(safeWebUrl(null)).toBeNull();
  });

  it("builds a map search per platform", () => {
    expect(mapsUrl("Community hall, Berlin", "ios")).toBe("https://maps.apple.com/?q=Community%20hall%2C%20Berlin");
    expect(mapsUrl("Hall", "android")).toBe("geo:0,0?q=Hall");
    expect(mapsUrl("Hall", "web")).toContain("google.com/maps/search");
  });

  it("shortens a link for display", () => {
    expect(shortUrl("https://meet.example.com/abc/")).toBe("meet.example.com/abc");
  });
});

describe("ticket wording", () => {
  it("explains each order state in plain words and never shows a code", () => {
    for (const status of ["RESERVED", "PAYMENT_PENDING", "CANCELLED", "EXPIRED", "REFUND_REQUESTED", "REFUNDED"]) {
      const note = orderStatusNote(status);
      expect(note).toBeTruthy();
      expect(note).not.toMatch(/[A-Z]{3,}_[A-Z]/);
    }
    expect(orderStatusNote("PAID")).toBeNull();
    expect(closedOrderMessage("CANCELLED")).toMatch(/nothing was charged/);
    expect(closedOrderMessage("REFUNDED")).toMatch(/refund/);
    expect(closedOrderMessage("SOMETHING_NEW")).toMatch(/no longer open/);
  });

  it("only valid tickets are live", () => {
    expect(isTicketLive("VALID")).toBe(true);
    for (const s of ["CHECKED_IN", "REFUNDED", "CANCELLED", "EXPIRED", "TRANSFERRED"]) {
      expect(isTicketLive(s)).toBe(false);
      expect(ticketStatusNote(s)).toBeTruthy();
    }
  });

  it("words the fee line", () => {
    expect(feeIncludedLine(2, 3.5, "EUR")).toBe("2 tickets · incl. €3.50 fee");
    expect(feeIncludedLine(1, 0, "EUR")).toBe("1 ticket");
  });

  it("says when sales open if no ticket type is on sale yet", () => {
    const type = (over: Partial<TicketType>): TicketType => ({
      id: "t", eventId: "e", name: "GA", description: null, priceAmount: 10, currencyCode: "EUR",
      quantityTotal: 10, quantitySold: 0, quantityReserved: 0, quantityAvailable: 10, maxPerOrder: 4,
      salesStartAt: null, salesEndAt: null, sortOrder: 0, active: true, ...over,
    });
    expect(salesOpenLabel([type({ salesStartAt: hours(72) })], "UTC", NOW)).toBe("Sales open 4 Jun");
    expect(salesOpenLabel([type({ salesStartAt: hours(72) }), type({ salesStartAt: null })], "UTC", NOW)).toBeNull();
    expect(salesOpenLabel([type({ salesStartAt: hours(-5) })], "UTC", NOW)).toBeNull();
  });
});

describe("refundOutlook", () => {
  const summary = (over: Partial<TicketSummary> = {}): TicketSummary => ({
    priceFrom: 10, currencyCode: "EUR", fewLeft: false, refundPolicy: "REFUND_UNTIL_CUTOFF",
    refundUntil: hours(24), ...over,
  });

  it("says refunds are automatic when the event was cancelled", () => {
    const o = refundOutlook(summary({ refundPolicy: "NO_REFUNDS", refundUntil: null }), "UTC", true, NOW);
    expect(o?.canAsk).toBe(false);
    expect(o?.note).toMatch(/processed automatically/);
  });

  it("closes the request for no-refund events and a passed window", () => {
    expect(refundOutlook(summary({ refundPolicy: "NO_REFUNDS", refundUntil: null }), "UTC", false, NOW)?.canAsk).toBe(false);
    expect(refundOutlook(summary({ refundUntil: hours(-1) }), "UTC", false, NOW)).toMatchObject({
      canAsk: false,
      note: "The refund window for this event has closed.",
    });
  });

  it("keeps the request open inside the window and when the policy is unknown", () => {
    expect(refundOutlook(summary(), "UTC", false, NOW)).toEqual({ canAsk: true, note: "Refundable until 2 Jun." });
    expect(refundOutlook(summary({ refundPolicy: "ORGANISER_DISCRETION", refundUntil: null }), "UTC", false, NOW)?.canAsk).toBe(true);
    expect(refundOutlook(null, "UTC", false, NOW)).toBeNull();
  });
});

describe("wallet grouping", () => {
  const ticket = (over: Partial<IssuedTicket>): IssuedTicket => ({
    id: "t", eventId: "e", eventTitle: "Night", eventStartsAt: hours(48), ticketTypeId: "x", ticketTypeName: "GA",
    ticketCode: "TK-1", qrPayload: "q", status: "VALID", checkedInAt: null, holderName: null, orderId: "o", ...over,
  });
  const group = (id: string, startsAt: string, statuses: IssuedTicket["status"][]): TicketGroup => ({
    eventId: id,
    eventTitle: id,
    eventStartsAt: startsAt,
    data: statuses.map((status, i) => ticket({ id: `${id}-${i}`, eventId: id, eventStartsAt: startsAt, status })),
  });

  it("puts events still to come first (soonest first) and past or fully closed ones after", () => {
    const { upcoming, past } = splitWalletGroups(
      [
        group("later", hours(200), ["VALID"]),
        group("soon", hours(5), ["VALID", "CHECKED_IN"]),
        group("gone", hours(-100), ["CHECKED_IN"]),
        group("refunded", hours(50), ["REFUNDED", "CANCELLED"]),
        group("recent", hours(-30), ["VALID"]),
      ],
      NOW,
    );
    expect(upcoming.map((g) => g.eventId)).toEqual(["soon", "later"]);
    expect(past.map((g) => g.eventId)).toEqual(["refunded", "recent", "gone"]);
  });

  it("keeps an event that started a few hours ago in upcoming", () => {
    expect(splitWalletGroups([group("tonight", hours(-3), ["VALID"])], NOW).upcoming).toHaveLength(1);
  });
});
