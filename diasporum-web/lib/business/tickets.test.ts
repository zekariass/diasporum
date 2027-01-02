import assert from "node:assert/strict";
import { test } from "node:test";
import { eventWhen } from "./format.ts";
import { eventStatus } from "./labels.ts";
import { draftFromTicket, payoutNote, payoutRows, settingsInput, ticketInput, ticketPrice, ticketState } from "./tickets.ts";
import type { TicketSummary, TicketType } from "./types.ts";

const now = new Date("2027-01-01T12:00:00Z");
const summary = (ledgerBalance: number, ledgerByEntryType: TicketSummary["ledgerByEntryType"], payout: Partial<TicketSummary["payout"]> = {}): TicketSummary => ({
  ordersPaid: 1, ledgerByEntryType,
  payout: { ledgerBalance, pendingPayouts: 0, availableBalance: ledgerBalance, minPayoutAmount: 10, eligibleAt: "2027-01-12T18:00:00Z", eligible: false, blockedReason: null, ...payout },
});
const type: TicketType = {
  id: "t", name: "Adult", description: "Entry", priceAmount: 12.5, currencyCode: "GBP", quantityTotal: 100, quantitySold: 30, quantityReserved: 2, quantityAvailable: 68,
  maxPerOrder: 6, salesStartAt: "2026-12-01T09:00:10Z", salesEndAt: "2027-01-09T11:00:00Z", active: true,
};
const event = { stored: null, currencyCode: "GBP", timezone: "Europe/London", startsAt: "2027-01-09T11:00:00Z", now };
const input = (r: ReturnType<typeof ticketInput>) => {
  assert.ok(r.ok, r.ok ? "" : r.error);
  return r.input;
};
const error = (r: ReturnType<typeof ticketInput>) => (r.ok ? "" : r.error);

test("prices", () => {
  assert.equal(ticketPrice(0, "GBP"), "Free");
  assert.equal(ticketPrice(1032.1, "GBP"), "£1,032.10");
  assert.equal(ticketPrice(1500, "JPY"), "JP¥1,500");
});

test("the payout rows add up to what is left", () => {
  const cases = [
    summary(1607.4, { TICKET_SALE: { credit: 1692 }, PLATFORM_FEE: { debit: 84.6 } }),
    summary(70.3, { TICKET_SALE: { credit: 100 }, PLATFORM_FEE: { debit: 5 }, FEE_REFUND: { credit: 0.3 }, REFUND_DEDUCTION: { debit: 10 }, DISPUTE: { debit: 15 } }),
    summary(20, { TICKET_SALE: { credit: 100 }, PAYOUT: { debit: 80 } }),
    summary(93, { TICKET_SALE: { credit: 100 }, ADJUSTMENT: { debit: 7 } }),
    summary(100, { TICKET_SALE: { credit: 100 }, DISPUTE: { debit: 30 }, DISPUTE_REVERSAL: { credit: 30 } }),
  ].map(payoutRows);
  for (const { rows, total } of cases) assert.equal(Math.round(rows.reduce((sum, r) => sum + r.amount, 0) * 100), Math.round(total.amount * 100));
  assert.deepEqual(cases[0].rows, [{ label: "Ticket sales", amount: 1692 }, { label: "Fees", amount: -84.6 }]);
  assert.deepEqual(cases[1].rows.map((r) => r.label), ["Ticket sales", "Fees", "Refunds", "Disputed payments"]);
  assert.equal(cases[2].total.label, "Left to pay out");
  assert.deepEqual(cases[3].rows[1], { label: "Other changes", amount: -7 });
  // A dispute that was won leaves nothing to show.
  assert.equal(cases[4].rows.length, 1);
  assert.deepEqual(payoutRows(summary(0, {})).rows, [{ label: "Ticket sales", amount: 0 }]);
});

test("when the money can be asked for", () => {
  const note = (p: Partial<TicketSummary["payout"]>) => payoutNote(summary(50, {}, p), "GBP", "Europe/London", now);
  assert.equal(note({ eligible: true }), "£50.00 is ready. Ask for it in the app.");
  assert.equal(note({ blockedReason: "PAYOUT_NOT_YET_ELIGIBLE" }), "You can ask for this in the app from 12 Jan, after the event.");
  assert.equal(note({ blockedReason: "PAYOUT_BELOW_MINIMUM", availableBalance: 4 }), "Payouts start at £10.00.");
  assert.equal(note({ blockedReason: "PAYOUT_BELOW_MINIMUM", availableBalance: 0, pendingPayouts: 50 }), "Your payout is on its way.");
  assert.equal(note({ blockedReason: "PAYOUT_BELOW_MINIMUM", availableBalance: 0 }), "There is nothing to pay out.");
});

test("ticket sale settings", () => {
  const form = { selling: true, currency: "GBP", feeModel: "BUYER_PAYS", refundPolicy: "NO_REFUNDS", cutoffHours: "24" };
  const own = { feeModel: null, effectiveFeeModel: "BUYER_PAYS" };
  const all = { ticketed: true, currencyCode: "GBP", feeModel: null, refundPolicy: "NO_REFUNDS", refundCutoffHours: null };
  assert.deepEqual(settingsInput(form, own), { ok: true, input: all });
  assert.deepEqual(settingsInput({ ...form, feeModel: "SPLIT" }, own), { ok: true, input: { ...all, feeModel: "SPLIT" } });
  // An event that chose for itself keeps its choice, also when it is the default.
  assert.deepEqual(settingsInput(form, { feeModel: "SPLIT", effectiveFeeModel: "SPLIT" }), { ok: true, input: { ...all, feeModel: "BUYER_PAYS" } });
  assert.deepEqual(settingsInput({ ...form, refundPolicy: "REFUND_UNTIL_CUTOFF" }, own), { ok: true, input: { ...all, refundPolicy: "REFUND_UNTIL_CUTOFF", refundCutoffHours: 24 } });
  assert.match(error(settingsInput({ ...form, refundPolicy: "REFUND_UNTIL_CUTOFF", cutoffHours: "" }, own)), /hours/);
  assert.match(error(settingsInput({ ...form, currency: "" }, own)), /currency/);
  assert.deepEqual(settingsInput({ ...form, selling: false, currency: "" }, own), { ok: true, input: { ...all, ticketed: false, currencyCode: null } });
  assert.match(error(settingsInput(null, own)), /Reload/);
});

test("a new ticket", () => {
  const draft = { ...draftFromTicket(null, "Europe/London"), name: " Child ", price: "5", quantity: "50" };
  assert.deepEqual(input(ticketInput(draft, event)), { name: "Child", description: null, priceAmount: 5, quantityTotal: 50, maxPerOrder: 10 });
  assert.equal(input(ticketInput({ ...draft, price: "0" }, event)).priceAmount, 0);
  assert.equal(input(ticketInput({ ...draft, price: "12,5" }, event)).priceAmount, 12.5);
  assert.equal(input(ticketInput({ ...draft, salesStart: "2027-01-02T10:00" }, event)).salesStartAt, "2027-01-02T10:00:00.000Z");
  for (const [change, message] of [
    [{ name: "" }, /name/], [{ price: "" }, /price/], [{ price: "1.234" }, /price/], [{ quantity: "0" }, /at least 1/], [{ maxPerOrder: "" }, /one order/],
    [{ salesEnd: "2026-12-31T10:00" }, /future/], [{ salesStart: "2027-01-10T10:00" }, /before that/],
    [{ salesStart: "2027-01-05T10:00", salesEnd: "2027-01-05T10:00" }, /after it starts/], [{ salesStart: "soon" }, /complete/],
  ] as const) assert.match(error(ticketInput({ ...draft, ...change }, event)), message);
  assert.match(error(ticketInput({ ...draft, price: "12.50" }, { ...event, currencyCode: "JPY" })), /whole number/);
});

test("changing a ticket", () => {
  const same = { name: "Adult", description: "Entry", priceAmount: 12.5, quantityTotal: 100, maxPerOrder: 6, active: true };
  const draft = draftFromTicket(type, "Europe/London");
  const change = (d: object) => ticketInput({ ...draft, ...d }, { ...event, stored: type });
  assert.equal(draft.price, "12.50");
  // The stored sale start has seconds the field doesn't show: it isn't sent back changed.
  assert.deepEqual(input(change({})), same);
  assert.deepEqual(input(change({ description: "", active: false })), { ...same, description: "", active: false });
  assert.match(error(change({ quantity: "31" })), /^32 of these/);
  assert.match(error(change({ salesStart: "" })), /starts and ends/);
  // A sale that ended keeps its end while something else changes.
  const ended = { ...type, salesEndAt: "2026-12-20T11:00:00Z" };
  assert.equal(input(ticketInput({ ...draftFromTicket(ended, "Europe/London"), name: "Adults" }, { ...event, stored: ended })).name, "Adults");
});

test("whether a ticket can be bought", () => {
  const label = (t: Partial<TicketType>, closed = false) => ticketState({ ...type, ...t }, "Europe/London", now, closed).label;
  assert.equal(label({}), "On sale");
  assert.equal(label({}, true), "Ready");
  assert.equal(label({ active: false }), "Not on sale");
  assert.equal(label({ quantityAvailable: 0 }), "Sold out");
  assert.equal(label({ salesEndAt: "2027-01-01T11:00:00Z" }), "Sale ended");
  assert.equal(label({ salesStartAt: "2027-01-03T11:00:00Z" }), "On sale from 3 Jan");
});

test("an event's status and time", () => {
  const e = { status: "PUBLISHED", cancelledAt: null, startsAt: "2027-01-09T11:00:00Z", endsAt: null, onSale: false, soldOut: false };
  const label = (change: Partial<Parameters<typeof eventStatus>[0]>) => eventStatus({ ...e, ...change }, now).label;
  assert.equal(label({}), "Published");
  assert.equal(label({ onSale: true }), "On sale");
  assert.equal(label({ soldOut: true }), "Sold out");
  assert.equal(label({ startsAt: "2026-12-31T20:00:00Z", endsAt: "2027-01-01T13:00:00Z" }), "Published");
  assert.equal(label({ startsAt: "2026-12-31T20:00:00Z" }), "Finished");
  assert.equal(label({ status: "DRAFT", startsAt: "2026-12-31T20:00:00Z" }), "Draft");
  assert.equal(label({ cancelledAt: "2027-01-01T00:00:00Z", onSale: true }), "Cancelled");

  const when = (from: string, to: string | null) => eventWhen(from, to, "Europe/London", now);
  assert.equal(when("2027-01-09T11:00:00Z", "2027-01-09T18:00:00Z"), "Saturday 9 January, 11:00 to 18:00");
  assert.equal(when("2027-01-09T20:00:00Z", "2027-01-10T02:00:00Z"), "Saturday 9 January, 20:00 to Sunday 10 January, 02:00");
  assert.equal(when("2026-11-21T12:00:00Z", null), "Saturday 21 November 2026, 12:00");
});
