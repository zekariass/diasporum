import { currencyExponent, toMinor } from "./currency.ts";
import { fromLocal, toLocal } from "./event-time.ts";
import { money, shortDate } from "./format.ts";
import type { Money, TicketSummary, TicketType } from "./types.ts";

/** Ticket amounts, the ticket forms, and what they say. The backend sends amounts in whole units (12.5 for £12.50). */

/** Ticket prices have at most two decimals, like the backend. */
const digits = (currencyCode: string) => Math.min(currencyExponent(currencyCode), 2);

export function ticketMoney(amount: number, currencyCode: string): Money {
  const exponent = digits(currencyCode);
  return { amountMinor: Math.round(amount * 10 ** exponent), currencyCode, exponent };
}

/** "£12.50", or "Free". */
export function ticketPrice(amount: number, currencyCode: string): string {
  return amount === 0 ? "Free" : money(ticketMoney(amount, currencyCode));
}

// ---------------------------------------------------------------- payout

export interface PayoutRow {
  label: string;
  /** Negative when it is taken off. */
  amount: number;
}

/** How ticket sales become what the organiser gets. The rows always add up to `total`. */
export function payoutRows(summary: TicketSummary): { rows: PayoutRow[]; total: PayoutRow } {
  const net = (...types: string[]) => types.reduce((sum, type) => {
    const entry = summary.ledgerByEntryType[type];
    return sum + (entry?.credit ?? 0) - (entry?.debit ?? 0);
  }, 0);
  const balance = summary.payout.ledgerBalance;
  const sales = net("TICKET_SALE");
  const paidOut = net("PAYOUT");
  const taken = [
    { label: "Fees", amount: net("PLATFORM_FEE", "FEE_REFUND") },
    { label: "Refunds", amount: net("REFUND_DEDUCTION") },
    { label: "Disputed payments", amount: net("DISPUTE", "DISPUTE_REVERSAL") },
    { label: "Already paid to you", amount: paidOut },
  ];
  const other = balance - sales - taken.reduce((sum, r) => sum + r.amount, 0);
  const rows = [{ label: "Ticket sales", amount: sales }, ...taken, { label: "Other changes", amount: other }]
    .map((r) => ({ ...r, amount: Math.round(r.amount * 100) / 100 }))
    .filter((r) => r.label === "Ticket sales" || r.amount !== 0);
  return { rows, total: { label: paidOut < 0 ? "Left to pay out" : "You receive", amount: balance } };
}

/** When the money can be asked for. Asking is done in the app. */
export function payoutNote({ payout }: TicketSummary, currencyCode: string, timezone: string, now: Date): string {
  const amount = (n: number) => money(ticketMoney(n, currencyCode));
  if (payout.eligible) return `${amount(payout.availableBalance)} is ready. Ask for it in the app.`;
  switch (payout.blockedReason) {
    case "PAYOUT_BLOCKED_EVENT_CANCELLED":
      return "The event is cancelled, so nothing is paid out while buyers get their money back.";
    case "PAYOUT_BLOCKED_OPEN_DISPUTE":
      return "A buyer disputes a payment. Payouts go on once Diasporum has settled it.";
    case "PAYOUT_NOT_YET_ELIGIBLE":
      return `You can ask for this in the app from ${shortDate(payout.eligibleAt, timezone, now)}, after the event.`;
    case "PAYOUT_BELOW_MINIMUM":
      return payout.availableBalance > 0
        ? `Payouts start at ${amount(payout.minPayoutAmount)}.`
        : payout.pendingPayouts > 0 ? "Your payout is on its way." : "There is nothing to pay out.";
    default:
      return "This can't be paid out yet.";
  }
}

// ---------------------------------------------------------------- settings

export const REFUND_POLICIES = [
  { value: "NO_REFUNDS", label: "No refunds", detail: "Buyers can't ask for their money back." },
  { value: "ORGANISER_DISCRETION", label: "You decide", detail: "Buyers can ask, and you say yes or no in the app." },
  { value: "REFUND_UNTIL_EVENT", label: "Until the event starts", detail: "Buyers can get their money back any time before the start." },
  { value: "REFUND_UNTIL_CUTOFF", label: "Until some hours before", detail: "Buyers can get their money back until the number of hours you set." },
] as const;

export const FEE_MODELS = [
  { value: "BUYER_PAYS", label: "The buyer", detail: "The booking fee is added to the price. You receive the full ticket price." },
  { value: "ORGANISER_ABSORBS", label: "You", detail: "Buyers pay only the ticket price. The booking fee comes off what you receive." },
  { value: "SPLIT", label: "You and the buyer", detail: "The buyer pays part of the booking fee and the rest comes off what you receive." },
] as const;

export interface SettingsDraft {
  selling: boolean;
  currency: string;
  feeModel: string;
  refundPolicy: string;
  cutoffHours: string;
}

type Result = { ok: true; input: Record<string, unknown> } | { ok: false; error: string };
const fail = (error: string): Result => ({ ok: false, error });

function texts<K extends string>(form: unknown, keys: readonly K[], flag: string): (Record<K, string> & { flag: boolean }) | null {
  if (typeof form !== "object" || form === null) return null;
  const f = form as Record<string, unknown>;
  if (keys.some((key) => typeof f[key] !== "string") || typeof f[flag] !== "boolean") return null;
  return { ...(Object.fromEntries(keys.map((key) => [key, f[key]])) as Record<K, string>), flag: f[flag] as boolean };
}

/** `feeModel` is the event's own choice so far: null while it follows Diasporum's default. */
export function settingsInput(form: unknown, stored: { feeModel: string | null; effectiveFeeModel: string }): Result {
  const d = texts(form, ["currency", "feeModel", "refundPolicy", "cutoffHours"], "selling");
  if (!d) return fail("Something is off with this page. Reload it and try again.");
  if (d.flag && !/^[A-Z]{3}$/.test(d.currency)) return fail("Choose the currency you sell in.");
  const hours = d.cutoffHours.trim();
  const cutoff = d.refundPolicy === "REFUND_UNTIL_CUTOFF";
  if (cutoff && !/^[1-9]\d{0,3}$/.test(hours)) return fail("Say how many hours before the start refunds end.");
  return {
    ok: true,
    input: {
      ticketed: d.flag,
      currencyCode: d.currency || null,
      feeModel: stored.feeModel === null && d.feeModel === stored.effectiveFeeModel ? null : d.feeModel,
      refundPolicy: d.refundPolicy,
      refundCutoffHours: cutoff ? Number(hours) : null,
    },
  };
}

// ---------------------------------------------------------------- ticket types

export interface TicketDraft {
  name: string;
  description: string;
  /** As typed; 0 makes it free. */
  price: string;
  quantity: string;
  maxPerOrder: string;
  /** Date and time fields on the event's clock. Blank for a new ticket: from now, until the event starts. */
  salesStart: string;
  salesEnd: string;
  active: boolean;
}

export function draftFromTicket(stored: TicketType | null, timezone: string): TicketDraft {
  if (!stored) return { name: "", description: "", price: "", quantity: "", maxPerOrder: "10", salesStart: "", salesEnd: "", active: true };
  return {
    name: stored.name,
    description: stored.description ?? "",
    price: stored.priceAmount === 0 ? "0" : stored.priceAmount.toFixed(digits(stored.currencyCode)),
    quantity: String(stored.quantityTotal),
    maxPerOrder: String(stored.maxPerOrder),
    salesStart: toLocal(stored.salesStartAt, timezone),
    salesEnd: toLocal(stored.salesEndAt, timezone),
    active: stored.active,
  };
}

const COUNT = /^[1-9]\d{0,6}$/;

export function ticketInput(form: unknown, event: { stored: TicketType | null; currencyCode: string; timezone: string; startsAt: string; now: Date }): Result {
  const { stored, currencyCode, timezone } = event;
  const d = texts(form, ["name", "description", "price", "quantity", "maxPerOrder", "salesStart", "salesEnd"], "active");
  if (!d) return fail("Something is off with this page. Reload it and try again.");
  const name = d.name.trim();
  if (!name || name.length > 150) return fail("Give the ticket a name of up to 150 characters.");
  const exponent = digits(currencyCode);
  const minor = toMinor(d.price, exponent);
  if (minor === null) return fail(exponent === 0 ? "Use a whole number for the price, or 0 for a free ticket." : "Use a price like 12 or 12.50, or 0 for a free ticket.");
  const quantity = d.quantity.trim();
  if (!COUNT.test(quantity)) return fail("Say how many of these tickets there are, at least 1.");
  const taken = stored ? stored.quantitySold + stored.quantityReserved : 0;
  if (Number(quantity) < taken) return fail(`${taken} of these are sold or being bought, so there can't be fewer.`);
  const most = d.maxPerOrder.trim();
  if (!COUNT.test(most)) return fail("Say how many of these one order can have, at least 1.");

  const old = draftFromTicket(stored, timezone);
  const from = d.salesStart ? fromLocal(d.salesStart, timezone) : null;
  const until = d.salesEnd ? fromLocal(d.salesEnd, timezone) : null;
  if ((d.salesStart && !from) || (d.salesEnd && !until)) return fail("One of the sale dates isn't complete.");
  if (stored && (!from || !until)) return fail("Say when the sale starts and ends.");
  const now = event.now.toISOString();
  if (until && d.salesEnd !== old.salesEnd && until <= now) return fail("The sale must end in the future.");
  if ((until ?? event.startsAt) <= (from ?? now)) {
    return fail(until ? "The sale must end after it starts." : "The sale ends when the event starts, so it must start before that. Or say when it ends.");
  }
  return {
    ok: true,
    input: {
      name,
      // An empty text clears it; leaving it out would keep the old one.
      description: d.description.trim() || (stored ? "" : null),
      priceAmount: minor / 10 ** exponent,
      quantityTotal: Number(quantity),
      maxPerOrder: Number(most),
      ...(from && d.salesStart !== old.salesStart ? { salesStartAt: from } : {}),
      ...(until && d.salesEnd !== old.salesEnd ? { salesEndAt: until } : {}),
      ...(stored ? { active: d.flag } : {}),
    },
  };
}

/** Whether a ticket can be bought now, and if not why. `closed`: the event itself isn't open to buyers. */
export function ticketState(t: TicketType, timezone: string, now: Date, closed: boolean): { label: string; tone: "green" | "grey" | "amber" } {
  if (!t.active) return { label: "Not on sale", tone: "grey" };
  if (new Date(t.salesEndAt) <= now) return { label: "Sale ended", tone: "grey" };
  if (t.quantityAvailable <= 0) return { label: "Sold out", tone: "amber" };
  if (new Date(t.salesStartAt) > now) return { label: `On sale from ${shortDate(t.salesStartAt, timezone, now)}`, tone: "grey" };
  return closed ? { label: "Ready", tone: "grey" } : { label: "On sale", tone: "green" };
}
