/**
 * Organiser ticketing setup — pure helpers: money parsing, draft validation
 * and request building for ticket types / promo codes, display labels and
 * friendly copy for the setup error codes. The backend re-validates
 * everything; these checks only stop obviously bad input before a round trip.
 */

import { formatAmount } from "@/features/billing/utils/billing-format";
import type {
  DiscountType,
  FeePaidBy,
  PromoCode,
  PromoCodeInput,
  RefundPolicy,
  TicketType,
  TicketTypeInput,
} from "../types/ticket-types";
import { friendlyTicketMessage, ticketErrorCode } from "./ticket-errors";

/**
 * Currencies tickets can be sold in when the server does not say (older backend). The server's
 * allow-list (`TicketingSettings.allowedCurrencies`) wins: a currency joins it only after its
 * live payment checks have passed, so the app never offers a free-text "other" code.
 */
export const DEFAULT_TICKET_CURRENCIES = ["AUD", "CAD", "EUR", "GBP", "USD"];

/** The currencies to offer: the server's list, or the default when it sent none. */
export function ticketCurrencyOptions(allowed: readonly string[] | null | undefined): string[] {
  const list = allowed && allowed.length > 0 ? allowed : DEFAULT_TICKET_CURRENCIES;
  return Array.from(new Set(list.map((c) => c.trim().toUpperCase()))).sort();
}

/**
 * True when an event already uses a currency the platform no longer enables for paid sales: free
 * tickets still work, paid checkout is refused until the organiser can switch (only possible while
 * no ticket types exist) or support enables the currency.
 */
export function currencyPausedForPaidSales(
  current: string | null | undefined,
  allowed: readonly string[] | null | undefined,
): boolean {
  if (!current) return false;
  return !ticketCurrencyOptions(allowed).includes(current.trim().toUpperCase());
}

export const REFUND_POLICIES: { value: RefundPolicy; label: string; hint: string }[] = [
  { value: "NO_REFUNDS", label: "No refunds", hint: "Buyers can't request a refund." },
  { value: "ORGANISER_DISCRETION", label: "Your decision", hint: "Buyers can ask; you approve or reject each request." },
  { value: "REFUND_UNTIL_EVENT", label: "Until the event starts", hint: "Buyers can get a refund any time before the start." },
  { value: "REFUND_UNTIL_CUTOFF", label: "Until a cut-off", hint: "Buyers can get a refund until a number of hours before the start." },
];

export const FEE_MODELS: { value: FeePaidBy; label: string; hint: string }[] = [
  { value: "BUYER_PAYS", label: "Buyer pays", hint: "The booking fee is added on top of the ticket price." },
  { value: "ORGANISER_ABSORBS", label: "I absorb it", hint: "Buyers pay the ticket price; the fee comes out of your payout." },
  { value: "SPLIT", label: "Split", hint: "The fee is shared between you and the buyer." },
];

/** Shown beside the refund policy choice. The backend refuses a change once a ticket is sold. */
export const REFUND_FREEZE_WARNING =
  "Choose carefully: once a ticket has been sold the refund policy is locked, because buyers keep the terms they bought under.";

export const REFUND_LOCKED_NOTICE =
  "Tickets have already been sold, so the refund policy is locked. Buyers keep the terms they bought under.";

/** Explains what cancelling an event does to money. Shared wording for every cancel prompt. */
export const CANCEL_EVENT_EXPLANATION =
  "If you cancel this event, every paid ticket is refunded to the buyer automatically, and nobody else can book. You don't need to refund anyone by hand. Money already refunded can't be paid out to you.";

export function refundPolicyLabel(policy: RefundPolicy, cutoffHours: number | null): string {
  if (policy === "REFUND_UNTIL_CUTOFF") {
    return cutoffHours ? `Refunds until ${cutoffHours}h before the start` : "Refunds until a cut-off";
  }
  return REFUND_POLICIES.find((p) => p.value === policy)?.label ?? policy;
}

export function feeModelLabel(model: FeePaidBy): string {
  return FEE_MODELS.find((m) => m.value === model)?.label ?? model;
}

/**
 * How many decimals prices in a currency can carry (GBP 2, JPY/UGX 0). Capped
 * at 2, like the backend, whose amounts are stored with two decimals.
 */
export function currencyDigits(code: string | null | undefined): number {
  if (!code) return 2;
  try {
    const digits = new Intl.NumberFormat("en", { style: "currency", currency: code.trim().toUpperCase() })
      .resolvedOptions().maximumFractionDigits;
    return Math.min(typeof digits === "number" ? digits : 2, 2);
  } catch {
    return 2;
  }
}

/** "12.50" / "12,50" / "12" → number; "" → null; anything else (or too many decimals) → NaN. */
export function parseMoney(input: string, digits = 2): number | null {
  const s = input.trim().replace(",", ".");
  if (!s) return null;
  const pattern = digits <= 0 ? /^\d+$/ : new RegExp(`^\\d+(\\.\\d{1,${digits}})?$`);
  if (!pattern.test(s)) return Number.NaN;
  return Number(s);
}

/** "Enter a price like 12 or 12.50" — or "a whole number" for currencies without decimals. */
export function priceHint(currency: string | null | undefined): string {
  return currencyDigits(currency) <= 0
    ? "Enter a whole-number price, like 1500 (this currency has no decimals)."
    : "Enter a price like 12 or 12.50.";
}

/** Positive whole number, "" → null, anything else → NaN. */
export function parseCount(input: string): number | null {
  const s = input.trim();
  if (!s) return null;
  if (!/^\d+$/.test(s)) return Number.NaN;
  return Number(s);
}

export function normaliseCurrency(input: string): string {
  return input.trim().toUpperCase();
}

export function isCurrencyCode(input: string): boolean {
  return /^[A-Z]{3}$/.test(normaliseCurrency(input));
}

/** "YYYY-MM-DD" → end of that local day as an ISO instant; "" → undefined. */
export function endOfLocalDay(date: string): string | undefined | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date.trim());
  if (!date.trim()) return undefined;
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 23, 59, 0, 0);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** "YYYY-MM-DD" → start of that local day as an ISO instant; "" → undefined. */
export function startOfLocalDay(date: string): string | undefined | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date.trim());
  if (!date.trim()) return undefined;
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 0, 0, 0, 0);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** ISO instant → local "YYYY-MM-DD" for the date field. */
export function localDate(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// ── Ticket type drafts ──────────────────────────────────────────────────────

export interface TicketTypeDraft {
  name: string;
  description: string;
  free: boolean;
  price: string;
  quantity: string;
  maxPerOrder: string;
  /** "YYYY-MM-DD"; "" = on sale as soon as it's saved. */
  salesStartDate: string;
  /** "YYYY-MM-DD"; "" = sales end when the event starts. */
  salesEndDate: string;
  active: boolean;
}

export function emptyTicketTypeDraft(): TicketTypeDraft {
  return {
    name: "",
    description: "",
    free: false,
    price: "",
    quantity: "",
    maxPerOrder: "10",
    salesStartDate: "",
    salesEndDate: "",
    active: true,
  };
}

export function draftFromTicketType(t: TicketType): TicketTypeDraft {
  return {
    name: t.name,
    description: t.description ?? "",
    free: t.priceAmount === 0,
    price: t.priceAmount === 0 ? "" : String(t.priceAmount),
    quantity: String(t.quantityTotal),
    maxPerOrder: String(t.maxPerOrder),
    salesStartDate: localDate(t.salesStartAt),
    salesEndDate: localDate(t.salesEndAt),
    active: t.active,
  };
}

export type TicketTypeField = "name" | "price" | "quantity" | "maxPerOrder" | "salesStart" | "salesEnd";
export type TicketTypeErrors = Partial<Record<TicketTypeField, string>>;

/** Per-field problems, so the form can mark the exact input. Empty = fine. */
export function ticketTypeErrors(d: TicketTypeDraft, existing?: TicketType, currency?: string | null): TicketTypeErrors {
  const errors: TicketTypeErrors = {};
  const name = d.name.trim();
  if (!name) errors.name = "Give the ticket type a name.";
  else if (name.length > 150) errors.name = "Keep the name under 150 characters.";

  if (!d.free) {
    const price = parseMoney(d.price, currencyDigits(currency));
    if (price === null || Number.isNaN(price)) errors.price = priceHint(currency) + " Or mark the ticket as free.";
    else if (price === 0) errors.price = "Mark the ticket as free instead of a price of 0.";
  }

  const quantity = parseCount(d.quantity);
  if (quantity === null || Number.isNaN(quantity) || quantity < 1) {
    errors.quantity = "Enter how many tickets are available (at least 1).";
  } else if (existing && quantity < existing.quantitySold + existing.quantityReserved) {
    errors.quantity = `${existing.quantitySold + existing.quantityReserved} of these are already sold or held, so the total can't be lower.`;
  }

  const maxPerOrder = parseCount(d.maxPerOrder);
  if (maxPerOrder === null || Number.isNaN(maxPerOrder) || maxPerOrder < 1) {
    errors.maxPerOrder = "Enter a per-order limit of at least 1.";
  } else if (!Number.isNaN(quantity) && quantity != null && maxPerOrder > quantity && quantity >= 1) {
    errors.maxPerOrder = "The per-order limit can't be more than the tickets available.";
  }

  const start = startOfLocalDay(d.salesStartDate);
  const end = endOfLocalDay(d.salesEndDate);
  if (start === null) errors.salesStart = "Choose the date sales open.";
  if (end === null) errors.salesEnd = "Choose the date sales close.";
  const endChanged = !existing || d.salesEndDate !== localDate(existing.salesEndAt);
  if (endChanged && typeof end === "string" && new Date(end).getTime() <= Date.now()) {
    errors.salesEnd = "The sales end date must be in the future.";
  }
  if (typeof start === "string" && typeof end === "string" && new Date(end).getTime() <= new Date(start).getTime()) {
    errors.salesEnd = "Sales must close after they open.";
  }
  return errors;
}

/**
 * Validated request body, or the first problem as user copy (plus every field problem).
 * `eventStartsAt` is when sales close once the end date of an existing type is emptied.
 */
export function ticketTypeRequest(
  d: TicketTypeDraft,
  existing?: TicketType,
  currency?: string | null,
  eventStartsAt?: string | null,
): { ok: true; body: TicketTypeInput } | { ok: false; error: string; errors: TicketTypeErrors } {
  const errors = ticketTypeErrors(d, existing, currency);
  const first = Object.values(errors)[0];
  if (first) return { ok: false, error: first, errors };
  const price = d.free ? 0 : (parseMoney(d.price, currencyDigits(currency)) as number);
  const body: TicketTypeInput = {
    name: d.name.trim(),
    // An empty text clears it; null would keep the old one.
    description: d.description.trim() || (existing ? "" : null),
    priceAmount: price,
    quantityTotal: parseCount(d.quantity) as number,
    maxPerOrder: parseCount(d.maxPerOrder) as number,
  };
  // Dates are only sent when they changed: the server keeps the current window
  // otherwise. It always has one, so an emptied date becomes what a new type
  // gets: on sale now, until the event starts.
  const start = startOfLocalDay(d.salesStartDate);
  if (start && (!existing || d.salesStartDate !== localDate(existing.salesStartAt))) body.salesStartAt = start;
  else if (existing?.salesStartAt && !start && new Date(existing.salesStartAt).getTime() > Date.now()) {
    body.salesStartAt = new Date().toISOString();
  }
  const end = endOfLocalDay(d.salesEndDate);
  if (end && (!existing || d.salesEndDate !== localDate(existing.salesEndAt))) body.salesEndAt = end;
  else if (existing && !end && eventStartsAt && eventStartsAt !== existing.salesEndAt) body.salesEndAt = eventStartsAt;
  if (existing) body.active = d.active;
  return { ok: true, body };
}

export function ticketTypePriceLabel(t: TicketType): string {
  return t.priceAmount === 0 ? "Free" : formatAmount(t.priceAmount, t.currencyCode);
}

/** "On sale from 3 Jun" / "Sales close 10 Jun" / "Sales ended" — what the sale window means right now. */
export function ticketTypeWindowLabel(t: Pick<TicketType, "salesStartAt" | "salesEndAt">, now: number = Date.now()): string {
  const short = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" });
  if (t.salesStartAt && new Date(t.salesStartAt).getTime() > now) return `On sale from ${short(t.salesStartAt)}`;
  if (t.salesEndAt) {
    return new Date(t.salesEndAt).getTime() <= now ? "Sales ended" : `Sales close ${short(t.salesEndAt)}`;
  }
  return "";
}

// ── Promo code drafts ───────────────────────────────────────────────────────

export interface PromoDraft {
  code: string;
  discountType: DiscountType;
  value: string;
  maxUses: string;
  maxUsesPerUser: string;
  /** Empty = every ticket type. */
  ticketTypeIds: string[];
  /** "YYYY-MM-DD"; "" = no end date. */
  validUntilDate: string;
  active: boolean;
}

export function emptyPromoDraft(): PromoDraft {
  return {
    code: "",
    discountType: "PERCENTAGE",
    value: "",
    maxUses: "",
    maxUsesPerUser: "1",
    ticketTypeIds: [],
    validUntilDate: "",
    active: true,
  };
}

export function draftFromPromo(p: PromoCode): PromoDraft {
  return {
    code: p.code,
    discountType: p.discountType,
    value: String(p.discountValue),
    maxUses: p.maxUses == null ? "" : String(p.maxUses),
    maxUsesPerUser: p.maxUsesPerUser == null ? "" : String(p.maxUsesPerUser),
    ticketTypeIds: p.applicableTicketTypeIds ?? [],
    validUntilDate: localDate(p.validUntil),
    active: p.active,
  };
}

export type PromoField = "code" | "value" | "maxUses" | "maxUsesPerUser" | "validUntil";
export type PromoErrors = Partial<Record<PromoField, string>>;

export function promoErrors(d: PromoDraft, existing?: PromoCode, currency?: string | null): PromoErrors {
  const errors: PromoErrors = {};
  const code = d.code.trim().toUpperCase();
  if (!existing && (code.length < 2 || code.length > 50 || !/^[A-Z0-9_-]+$/.test(code))) {
    errors.code = "Use 2–50 letters, numbers, - or _ for the code.";
  }
  const percentage = d.discountType === "PERCENTAGE";
  const value = parseMoney(d.value, percentage ? 2 : currencyDigits(currency));
  if (value === null || Number.isNaN(value) || value <= 0) {
    errors.value = percentage
      ? "Enter a discount between 1 and 100%."
      : currencyDigits(currency) <= 0
        ? "Enter the discount as a whole amount."
        : "Enter the discount amount, like 5 or 5.50.";
  } else if (percentage && value > 100) {
    errors.value = "A percentage discount can't be more than 100%.";
  }
  const maxUses = parseCount(d.maxUses);
  const perUser = parseCount(d.maxUsesPerUser);
  if (Number.isNaN(maxUses) || maxUses === 0) errors.maxUses = "Use a whole number of at least 1, or leave it empty for no limit.";
  else if (existing && maxUses != null && maxUses < existing.usedCount) {
    errors.maxUses = `This code was already used ${existing.usedCount} times, so the limit can't be lower.`;
  }
  if (Number.isNaN(perUser) || perUser === 0) errors.maxUsesPerUser = "Use a whole number of at least 1, or leave it empty for no limit.";
  else if (maxUses != null && !Number.isNaN(maxUses) && perUser != null && perUser > maxUses) {
    errors.maxUsesPerUser = "Uses per person can't be more than the total uses.";
  }
  const until = endOfLocalDay(d.validUntilDate);
  if (until === null) errors.validUntil = "Choose the last day the code works.";
  else if (until && (!existing || d.validUntilDate !== localDate(existing.validUntil)) && new Date(until).getTime() <= Date.now()) errors.validUntil = "The end date must be in the future.";
  return errors;
}

export function promoRequest(
  d: PromoDraft,
  existing?: PromoCode,
  currency?: string | null,
): { ok: true; body: PromoCodeInput } | { ok: false; error: string; errors: PromoErrors } {
  const errors = promoErrors(d, existing, currency);
  const first = Object.values(errors)[0];
  if (first) return { ok: false, error: first, errors };
  const percentage = d.discountType === "PERCENTAGE";
  const body: PromoCodeInput = {
    discountValue: parseMoney(d.value, percentage ? 2 : currencyDigits(currency)) as number,
    maxUses: parseCount(d.maxUses),
    maxUsesPerUser: parseCount(d.maxUsesPerUser),
    applicableTicketTypeIds: d.ticketTypeIds.length ? d.ticketTypeIds : null,
  };
  // An end date nobody touched keeps its exact time, which may not be the end of a day here.
  const untilKept = existing?.validUntil && d.validUntilDate === localDate(existing.validUntil);
  const until = untilKept ? existing.validUntil : endOfLocalDay(d.validUntilDate);
  if (until) body.validUntil = until;
  if (existing) {
    body.active = d.active;
  } else {
    body.code = d.code.trim().toUpperCase();
    body.discountType = d.discountType;
  }
  return { ok: true, body };
}

export function promoDiscountLabel(p: Pick<PromoCode, "discountType" | "discountValue">, currency: string | null): string {
  if (p.discountType === "PERCENTAGE") return `${p.discountValue}% off`;
  return `${currency ? formatAmount(p.discountValue, currency) : p.discountValue} off`;
}

export function promoUsageLabel(p: PromoCode): string {
  return p.maxUses == null ? `Used ${p.usedCount} times` : `Used ${p.usedCount} of ${p.maxUses}`;
}

// ── Errors ──────────────────────────────────────────────────────────────────

/** Setup-specific copy; codes shared with buying (e.g. TICKET_QUANTITY_INVALID) differ here. */
const SETUP_ERROR_MESSAGES: Record<string, string> = {
  NOT_EVENT_ORGANIZER: "Only the event's organisers can manage tickets. If you manage this through a business account, check that the account is active.",
  NOT_EVENT_FINANCE_MANAGER: "Only the event owner or a business finance manager can change the refund policy or fees.",
  EVENT_ENDED: "This event has already ended, so its tickets can't be changed.",
  FREE_TICKET_LIMIT_REACHED: "You've reached the limit for free tickets on this event. Set a price or lower the quantity.",
  EVENT_NOT_EDITABLE: "This event was cancelled or deleted, so its tickets can't be changed.",
  EVENT_NOT_TICKETED: "Turn on ticket sales and choose a currency first.",
  TICKET_CURRENCY_REQUIRED: "Choose the currency tickets are sold in.",
  TICKET_CURRENCY_LOCKED: "The currency can't change once ticket types exist.",
  TICKET_CURRENCY_MISMATCH: "Ticket prices must use the event's currency.",
  CURRENCY_INVALID: "That isn't a recognised currency code.",
  TICKET_FEE_MODEL_INVALID: "Choose who pays the booking fee.",
  TICKET_FEE_SPLIT_UNCONFIGURED: "Splitting the fee isn't available for this event yet. Choose another option.",
  REFUND_POLICY_INVALID: "Choose a refund policy.",
  REFUND_CUTOFF_REQUIRED: "Enter how many hours before the start refunds close.",
  TICKET_TYPE_NAME_INVALID: "Give the ticket type a name (up to 150 characters).",
  TICKET_PRICE_INVALID: "That price isn't valid for this currency.",
  TICKET_QUANTITY_INVALID: "Enter how many tickets are available (at least 1).",
  TICKET_QUANTITY_BELOW_SOLD: "More tickets than that are already sold or held.",
  MAX_PER_ORDER_INVALID: "Enter a per-order limit of at least 1.",
  SALES_WINDOW_INVALID: "Sales must end after they start.",
  TICKET_TYPE_NOT_FOUND: "This ticket type no longer exists.",
  PROMO_CODE_FORMAT_INVALID: "Use 2–50 characters for the code.",
  PROMO_DISCOUNT_TYPE_INVALID: "Choose a percentage or a fixed amount.",
  PROMO_DISCOUNT_INVALID: "That discount isn't valid.",
  PROMO_LIMIT_INVALID: "Usage limits must be at least 1.",
  PROMO_WINDOW_INVALID: "The code must end after it starts.",
  PROMO_CODE_EXISTS: "This event already has a code with that name.",
  PROMO_TICKET_TYPE_INVALID: "One of the selected ticket types isn't part of this event.",
  PROMO_MAX_USES_BELOW_USED: "This code was already used more times than that.",
  PROMO_CODE_NOT_FOUND: "This promo code no longer exists.",
  REFUND_POLICY_LOCKED: REFUND_LOCKED_NOTICE,
  TICKET_FEES_NOT_CONFIGURED: "Paid tickets can't be sold in this currency yet. Choose another currency, or sell free tickets only.",
  TICKET_CURRENCY_NOT_SUPPORTED: "Tickets can't be sold in this currency yet. Choose one of the listed currencies.",
  EVENT_NOT_FOUND: "This event no longer exists.",
  TICKETING_CONSTRAINT_VIOLATION: "That change conflicts with existing sales. Refresh and try again.",
};

export function setupErrorMessage(err: unknown, fallback = "Couldn't save. Please try again."): string {
  const code = ticketErrorCode(err);
  if (code && SETUP_ERROR_MESSAGES[code]) return SETUP_ERROR_MESSAGES[code];
  return friendlyTicketMessage(err, fallback);
}

// ── Fee preview ─────────────────────────────────────────────────────────────

export interface FeePreview {
  ticketPrice: number;
  /** The part of the booking fee the buyer pays on top. */
  bookingFee: number;
  buyerPays: number;
  /** Exactly what reaches the organiser, when the server's quote is enough to know it. */
  youReceive: number | null;
  feeModel: string;
}

/**
 * Reads the server's one-ticket quote as "what the buyer pays / what you
 * receive". The quote only carries the buyer's share of the fee, so the
 * organiser's takings are exact only when the buyer pays all of it; otherwise
 * `youReceive` is null and the copy explains that a fee comes off the payout.
 */
export function feePreviewFromQuote(q: { subtotalAmount: number; platformFeeAmount: number; totalAmount: number; feePaidBy: string }): FeePreview {
  return {
    ticketPrice: q.subtotalAmount,
    bookingFee: q.platformFeeAmount,
    buyerPays: q.totalAmount,
    youReceive: q.feePaidBy === "BUYER_PAYS" ? q.subtotalAmount : null,
    feeModel: q.feePaidBy,
  };
}

/** What the organiser receives under each fee model, in plain words. */
export const FEE_RECEIVE_NOTE: Record<FeePaidBy, string> = {
  BUYER_PAYS: "You receive the full ticket price. The booking fee is added on top for the buyer.",
  ORGANISER_ABSORBS: "The buyer pays only the ticket price. The booking fee is taken from what you receive.",
  SPLIT: "The booking fee is shared: the buyer pays part on top of the price and the rest is taken from what you receive.",
};
