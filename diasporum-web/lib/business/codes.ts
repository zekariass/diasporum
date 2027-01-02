import { currencyExponent, toMinor } from "./currency.ts";
import { fromLocal, toLocal } from "./event-time.ts";
import { money, plural } from "./format.ts";
import type { StatusLook } from "./labels.ts";
import { ticketMoney } from "./tickets.ts";
import type { DiscountCode, Money, PromoCode, TicketType } from "./types.ts";

/** Words and rules for the codes buyers type when they pay: discount codes of a shop, promo codes of an event. */

export type CodeKind = "PERCENTAGE" | "FIXED_AMOUNT" | "FREE_SHIPPING";

/** A code of either kind, as the pages show it. */
export interface Code {
  id: string;
  code: string;
  kind: CodeKind;
  /** For PERCENTAGE. */
  percent: number;
  /** For FIXED_AMOUNT. */
  off: Money | null;
  /** The amount comes off every ticket, not once off the order. */
  perTicket: boolean;
  used: number;
  limit: number | null;
  perBuyer: number | null;
  startsAt: string;
  endsAt: string | null;
  state: "ON" | "PAUSED" | "ENDED";
}

const KINDS: readonly string[] = ["PERCENTAGE", "FIXED_AMOUNT", "FREE_SHIPPING"];
const kindOf = (value: string) => (KINDS.includes(value) ? value : "PERCENTAGE") as CodeKind;

export function codeOfShop(d: DiscountCode): Code {
  return {
    id: d.id, code: d.code, kind: kindOf(d.discountType), percent: d.discountValue ?? 0,
    off: d.discountType === "FIXED_AMOUNT" && d.currencyCode
      ? { amountMinor: d.discountValue ?? 0, currencyCode: d.currencyCode, exponent: currencyExponent(d.currencyCode) }
      : null,
    perTicket: false, used: d.redemptionCount, limit: d.totalUsageLimit, perBuyer: d.perUserUsageLimit,
    startsAt: d.startsAt, endsAt: d.endsAt, state: d.status === "ACTIVE" ? "ON" : d.status === "PAUSED" ? "PAUSED" : "ENDED",
  };
}

export function codeOfEvent(p: PromoCode): Code {
  return {
    id: p.id, code: p.code, kind: kindOf(p.discountType), percent: p.discountValue,
    off: p.discountType === "FIXED_AMOUNT" && p.currencyCode ? ticketMoney(p.discountValue, p.currencyCode) : null,
    perTicket: true, used: p.usedCount, limit: p.maxUses, perBuyer: p.maxUsesPerUser,
    startsAt: p.validFrom, endsAt: p.validUntil, state: p.active ? "ON" : "PAUSED",
  };
}

// ---------------------------------------------------------------- what a code is doing

export const CODE_TABS = [
  { show: "ACTIVE", label: "Active" },
  { show: "PAUSED", label: "Paused" },
  { show: "SOON", label: "Not started" },
  { show: "ENDED", label: "Ended" },
] as const;

export type CodeTab = (typeof CODE_TABS)[number]["show"];

const past = (iso: string | null, now: Date) => iso !== null && new Date(iso) <= now;
const usedUp = (c: Code) => c.limit !== null && c.used >= c.limit;

/** `closed`: the event is over or cancelled, so that none of its codes work any more. */
export function codeTab(c: Code, now: Date, closed = false): CodeTab {
  if (closed || c.state === "ENDED" || past(c.endsAt, now) || usedUp(c)) return "ENDED";
  if (c.state === "PAUSED") return "PAUSED";
  return past(c.startsAt, now) ? "ACTIVE" : "SOON";
}

const LOOKS: Record<CodeTab, StatusLook> = {
  ACTIVE: { label: "Active", tone: "green" },
  PAUSED: { label: "Paused", tone: "amber" },
  SOON: { label: "Not started", tone: "violet" },
  ENDED: { label: "Ended", tone: "grey" },
};

export function codeStatus(c: Code, now: Date, closed = false): StatusLook {
  const tab = codeTab(c, now, closed);
  return tab === "ENDED" && !closed && c.state !== "ENDED" && !past(c.endsAt, now) ? { label: "All used", tone: "grey" } : LOOKS[tab];
}

/** The tab to open: where the chosen code is, else the one asked for, else the first with codes in it. */
export function openTab(chosen: CodeTab | null, asked: string, tabs: CodeTab[]): CodeTab {
  return chosen ?? CODE_TABS.find((t) => t.show === asked)?.show ?? CODE_TABS.find((t) => tabs.includes(t.show))?.show ?? "ACTIVE";
}

/** "10% off", "£5.00 off", "£5.00 off each ticket", "Free delivery" */
export function gives(c: Code): string {
  if (c.kind === "FREE_SHIPPING") return "Free delivery";
  return c.off ? `${money(c.off)} off${c.perTicket ? " each ticket" : ""}` : `${c.percent}% off`;
}

export const times = (n: number) => plural(n, "time");
export const usedText = (c: Code) => (c.used === 0 ? "Not used yet" : `Used ${times(c.used)}`);

/** "10 January", with the year when it isn't this one. */
export function dayText(iso: string, timezone: string, now: Date): string {
  const year = (at: Date) => toLocal(at.toISOString(), timezone).slice(0, 4);
  const at = new Date(iso);
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: timezone, day: "numeric", month: "long", ...(year(at) === year(now) ? {} : { year: "numeric" }),
  }).format(at);
}

/** An end at midnight belongs to the day before. */
const lastMoment = (iso: string) => new Date(new Date(iso).getTime() - 1).toISOString();
export const lastDayText = (iso: string, timezone: string, now: Date) => dayText(lastMoment(iso), timezone, now);

/** "Until 10 January", "Starts 15 January", "Ended 30 November", "No end date" */
export function whenText(c: Code, timezone: string, now: Date, closed = false): string {
  if (past(c.endsAt, now)) return `Ended ${lastDayText(c.endsAt!, timezone, now)}`;
  if (closed) return "Ended with the event";
  if (c.state === "ENDED") return "Ended early";
  if (usedUp(c)) return `Used ${c.used} of ${c.limit}`;
  if (c.state === "ON" && !past(c.startsAt, now)) return `Starts ${dayText(c.startsAt, timezone, now)}`;
  return c.endsAt ? `Until ${lastDayText(c.endsAt, timezone, now)}` : "No end date";
}

export function usableText(active: number): string {
  return active === 0 ? "No code can be used right now" : `${plural(active, "code")} can be used right now`;
}

/** The rules every code has; `scope` is what only this kind of code has. */
export function codeRules(c: Code, scope: { label: string; text: string }, timezone: string, now: Date): { label: string; text: string }[] {
  return [
    { label: "Gives", text: gives(c) },
    scope,
    { label: "Uses in all", text: c.limit === null ? "No limit" : String(c.limit) },
    { label: "Uses per buyer", text: c.perBuyer === null ? "No limit" : String(c.perBuyer) },
    { label: "Starts", text: dayText(c.startsAt, timezone, now) },
    { label: "Ends", text: c.endsAt ? lastDayText(c.endsAt, timezone, now) : "No end date" },
  ];
}

/** Names of the tickets a promo code works for. */
export function worksFor(ids: string[] | null, types: Pick<TicketType, "id" | "name">[]): string {
  if (ids === null) return "All tickets";
  return types.filter((t) => ids.includes(t.id)).map((t) => t.name).join(", ") || "No ticket";
}

// ---------------------------------------------------------------- the form

export interface CodeDraft {
  code: string;
  kind: string;
  /** Percent or amount, as typed. */
  value: string;
  /** Smallest order; shops only. */
  minimum: string;
  /** Ticket types it works for; events only. */
  tickets: string[];
  limit: string;
  perBuyer: string;
  /** Dates as in a date field: "2027-01-31". */
  starts: string;
  ends: string;
}

/** Ticket types to choose from: those on sale, and those the code already works for. */
export function ticketChoices(types: TicketType[], stored: PromoCode | null): TicketType[] {
  return types.filter((t) => t.active || stored?.applicableTicketTypeIds?.includes(t.id));
}

const day = (iso: string, timezone: string) => toLocal(iso, timezone).slice(0, 10);

export function newCode(tickets: string[], timezone: string, now: Date): CodeDraft {
  return { code: "", kind: "PERCENTAGE", value: "", minimum: "", tickets, limit: "", perBuyer: "", starts: day(now.toISOString(), timezone), ends: "" };
}

export function draftFromPromo(p: PromoCode, choices: string[], timezone: string): CodeDraft {
  const { off } = codeOfEvent(p);
  return {
    code: p.code,
    kind: p.discountType,
    value: off ? (off.amountMinor / 10 ** off.exponent).toFixed(off.exponent) : String(p.discountValue),
    minimum: "",
    tickets: p.applicableTicketTypeIds ?? choices,
    limit: p.maxUses === null ? "" : String(p.maxUses),
    perBuyer: p.maxUsesPerUser === null ? "" : String(p.maxUsesPerUser),
    starts: day(p.validFrom, timezone),
    ends: p.validUntil ? day(lastMoment(p.validUntil), timezone) : "",
  };
}

type Result = { ok: true; input: Record<string, unknown> } | { ok: false; error: string };
const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });

function parse(form: unknown): CodeDraft | null {
  if (typeof form !== "object" || form === null) return null;
  const f = form as Record<string, unknown>;
  const keys = ["code", "kind", "value", "minimum", "limit", "perBuyer", "starts", "ends"] as const;
  if (keys.some((k) => typeof f[k] !== "string") || !Array.isArray(f.tickets) || f.tickets.some((t) => typeof t !== "string")) return null;
  return { ...(Object.fromEntries(keys.map((k) => [k, f[k]])) as Omit<CodeDraft, "tickets">), tickets: f.tickets as string[] };
}

const COUNT = /^[1-9]\d{0,6}$/;
/** What the backend can store for a ticket code, in minor units. */
const MOST = 999_999_999_999;

/** Percent as a number, or an amount in minor units; null when it isn't one that a code can have. */
function valueOf(d: Pick<CodeDraft, "kind" | "value">, exponent: number): number | null {
  const typed = toMinor(d.value, d.kind === "PERCENTAGE" ? 2 : exponent);
  if (typed === null) return null;
  if (d.kind === "PERCENTAGE") return typed >= 100 && typed <= 10_000 ? typed / 100 : null;
  return typed > 0 && typed <= MOST ? typed : null;
}

interface Rules {
  kinds: readonly string[];
  shortest: number;
  longest: number;
  exponent: number;
  /** The code as it was, or null for a new one. */
  old: CodeDraft | null;
  used: number;
  mustEnd: boolean;
  timezone: string;
  now: Date;
}

interface Checked {
  code: string;
  kind: string;
  value: number | null;
  limit: number | null;
  perBuyer: number | null;
  startsAt: string;
  endsAt: string | null;
}

function check(d: CodeDraft, r: Rules): { ok: true; checked: Checked } | { ok: false; error: string } {
  const code = d.code.trim().toUpperCase();
  if (!r.old) {
    if (code.length < r.shortest || !/^[A-Z0-9_-]+$/.test(code)) return fail(`Use at least ${r.shortest} letters or numbers for the code, with no spaces.`);
    if (code.length > r.longest) return fail(`Use at most ${r.longest} letters or numbers for the code.`);
  }
  const kind = r.old ? r.old.kind : d.kind;
  if (!r.kinds.includes(kind)) return fail("Choose what the code gives.");
  const value = kind === "FREE_SHIPPING" ? null : valueOf({ kind, value: d.value }, r.exponent);
  if (value === null && kind === "PERCENTAGE") return fail("Enter a percentage from 1 to 100.");
  if (value === null && kind === "FIXED_AMOUNT") return fail(r.exponent === 0 ? "Enter how much money the code takes off, as a whole number." : "Enter how much money the code takes off.");
  const limit = d.limit.trim();
  const perBuyer = d.perBuyer.trim();
  if ((limit && !COUNT.test(limit)) || (perBuyer && !COUNT.test(perBuyer))) return fail("Enter the uses as a whole number, or leave them empty.");
  if (limit && Number(limit) < r.used) return fail(`This code was already used ${times(r.used)}. Enter ${r.used} or more.`);
  const startsAt = fromLocal(`${d.starts}T00:00`, r.timezone);
  const lastMinute = d.ends ? fromLocal(`${d.ends}T23:59`, r.timezone) : null;
  if (!startsAt || (r.mustEnd && !d.ends)) return fail(r.mustEnd ? "Choose when the code starts and ends." : "Choose when the code starts.");
  if (d.ends && !lastMinute) return fail("The end date isn't complete.");
  const endsAt = lastMinute && new Date(new Date(lastMinute).getTime() + 59_999).toISOString();
  if (d.ends && d.ends < d.starts) return fail("The end date must be after the start date.");
  if (endsAt && past(endsAt, r.now) && d.ends !== r.old?.ends) return fail("The end date has already passed.");
  return {
    ok: true,
    checked: { code, kind, value, limit: limit ? Number(limit) : null, perBuyer: perBuyer ? Number(perBuyer) : null, startsAt, endsAt },
  };
}

const BROKEN = "Something is off with this page. Reload it and try again.";

/** What to send to make a shop's code. Dates are days on the clock of `timezone`. */
export function discountInput(form: unknown, { currencyCode, timezone, now }: { currencyCode: string; timezone: string; now: Date }): Result {
  const d = parse(form);
  if (!d) return fail(BROKEN);
  const exponent = currencyExponent(currencyCode);
  const result = check(d, { kinds: KINDS, shortest: 3, longest: 64, exponent, old: null, used: 0, mustEnd: true, timezone, now });
  if (!result.ok) return result;
  const { code, kind, value, limit, perBuyer, startsAt, endsAt } = result.checked;
  const minimum = d.minimum.trim() ? toMinor(d.minimum, exponent) : 0;
  if (minimum === null) return fail(exponent === 0 ? "Enter the smallest order as a whole number, or leave it empty." : "Enter the smallest order as an amount like 25.00, or leave it empty.");
  return {
    ok: true,
    input: {
      code, discountType: kind, discountValue: value, currencyCode, minimumOrderAmountMinor: minimum || null,
      totalUsageLimit: limit, perUserUsageLimit: perBuyer, startsAt, endsAt,
    },
  };
}

/** What to send to make or change an event's code. Dates are days on the event's clock. */
export function promoInput(form: unknown, event: {
  stored: PromoCode | null;
  types: TicketType[];
  currencyCode: string;
  timezone: string;
  now: Date;
}): Result {
  const d = parse(form);
  if (!d) return fail(BROKEN);
  const { stored, timezone, now } = event;
  const { exponent } = ticketMoney(0, event.currencyCode);
  const choices = ticketChoices(event.types, stored).map((t) => t.id);
  const old = stored && draftFromPromo(stored, choices, timezone);
  const result = check(d, {
    kinds: ["PERCENTAGE", "FIXED_AMOUNT"], shortest: 2, longest: 50, exponent, old, used: stored?.usedCount ?? 0, mustEnd: false, timezone, now,
  });
  if (!result.ok) return result;
  const { code, kind, value, limit, perBuyer, startsAt, endsAt } = result.checked;
  const tickets = choices.filter((id) => d.tickets.includes(id));
  if (tickets.length === 0) return fail("Choose at least one ticket.");
  // A day that wasn't touched keeps its exact time, which may have been set in the app.
  const validFrom = old && d.starts === old.starts ? stored.validFrom : startsAt;
  const validUntil = old && d.ends === old.ends ? stored.validUntil : endsAt;
  if (validUntil && new Date(validUntil) <= new Date(validFrom)) return fail("The end date must be after the start date.");
  return {
    ok: true,
    input: {
      ...(stored ? {} : { code, discountType: kind }),
      discountValue: kind === "FIXED_AMOUNT" ? value! / 10 ** exponent : value,
      maxUses: limit,
      maxUsesPerUser: perBuyer,
      // All of them means every ticket, also those added later.
      applicableTicketTypeIds: tickets.length === choices.length ? null : tickets,
      validFrom,
      validUntil,
    },
  };
}

// ---------------------------------------------------------------- the example next to the form

/** What the code would take off `price`; 0 while nothing usable is typed. */
export function takesOff(d: Pick<CodeDraft, "kind" | "value">, price: Money): number {
  const value = d.kind === "FREE_SHIPPING" ? null : valueOf(d, price.exponent);
  if (value === null) return 0;
  return d.kind === "PERCENTAGE" ? Math.round((price.amountMinor * value) / 100) : Math.min(value, price.amountMinor);
}

/** A round order that the code can be used on and that an amount off doesn't use up. */
export function exampleOrder(d: Pick<CodeDraft, "kind" | "value" | "minimum">, currencyCode: string): Money {
  const exponent = currencyExponent(currencyCode);
  const off = d.kind === "FIXED_AMOUNT" ? valueOf(d, exponent) ?? 0 : 0;
  const smallest = Math.min(toMinor(d.minimum, exponent) ?? 0, MOST);
  return { amountMinor: Math.max(exponent === 0 ? 5000 : 50 * 10 ** exponent, smallest, 4 * off), currencyCode, exponent };
}
