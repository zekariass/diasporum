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

/** Offered as chips; any other ISO 4217 code can be typed. */
export const COMMON_CURRENCIES = ["GBP", "EUR", "USD", "CAD", "AUD", "NGN", "ETB", "KES", "GHS", "ZAR"];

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

export function refundPolicyLabel(policy: RefundPolicy, cutoffHours: number | null): string {
  if (policy === "REFUND_UNTIL_CUTOFF") {
    return cutoffHours ? `Refunds until ${cutoffHours}h before the start` : "Refunds until a cut-off";
  }
  return REFUND_POLICIES.find((p) => p.value === policy)?.label ?? policy;
}

export function feeModelLabel(model: FeePaidBy): string {
  return FEE_MODELS.find((m) => m.value === model)?.label ?? model;
}

/** "12.50" / "12,50" / "12" → number; "" → null; anything else → NaN. */
export function parseMoney(input: string): number | null {
  const s = input.trim().replace(",", ".");
  if (!s) return null;
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return Number.NaN;
  return Number(s);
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
    salesEndDate: localDate(t.salesEndAt),
    active: t.active,
  };
}

/** Validated request body, or the first problem as user copy. */
export function ticketTypeRequest(
  d: TicketTypeDraft,
  existing?: TicketType,
): { ok: true; body: TicketTypeInput } | { ok: false; error: string } {
  const name = d.name.trim();
  if (!name) return { ok: false, error: "Give the ticket type a name." };
  if (name.length > 150) return { ok: false, error: "Keep the name under 150 characters." };
  const price = d.free ? 0 : parseMoney(d.price);
  if (price === null || Number.isNaN(price)) {
    return { ok: false, error: "Enter a price like 12 or 12.50, or mark the ticket as free." };
  }
  if (!d.free && price === 0) return { ok: false, error: "Mark the ticket as free instead of a price of 0." };
  const quantity = parseCount(d.quantity);
  if (quantity === null || Number.isNaN(quantity) || quantity < 1) {
    return { ok: false, error: "Enter how many tickets are available (at least 1)." };
  }
  if (existing && quantity < existing.quantitySold + existing.quantityReserved) {
    return {
      ok: false,
      error: `${existing.quantitySold + existing.quantityReserved} of these are already sold or held, so the total can't be lower.`,
    };
  }
  const maxPerOrder = parseCount(d.maxPerOrder);
  if (maxPerOrder === null || Number.isNaN(maxPerOrder) || maxPerOrder < 1) {
    return { ok: false, error: "Enter a per-order limit of at least 1." };
  }
  const salesEnd = endOfLocalDay(d.salesEndDate);
  if (salesEnd === null) return { ok: false, error: "Enter the sales end date as YYYY-MM-DD." };
  if (salesEnd && new Date(salesEnd).getTime() <= Date.now()) {
    return { ok: false, error: "The sales end date must be in the future." };
  }
  const body: TicketTypeInput = {
    name,
    description: d.description.trim() || null,
    priceAmount: price,
    quantityTotal: quantity,
    maxPerOrder,
  };
  if (salesEnd) body.salesEndAt = salesEnd;
  if (existing) body.active = d.active;
  return { ok: true, body };
}

export function ticketTypePriceLabel(t: TicketType): string {
  return t.priceAmount === 0 ? "Free" : formatAmount(t.priceAmount, t.currencyCode);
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

export function promoRequest(
  d: PromoDraft,
  existing?: PromoCode,
): { ok: true; body: PromoCodeInput } | { ok: false; error: string } {
  const code = d.code.trim().toUpperCase();
  if (!existing && (code.length < 2 || code.length > 50 || !/^[A-Z0-9_-]+$/.test(code))) {
    return { ok: false, error: "Use 2–50 letters, numbers, - or _ for the code." };
  }
  const value = parseMoney(d.value);
  if (value === null || Number.isNaN(value) || value <= 0) {
    return {
      ok: false,
      error: d.discountType === "PERCENTAGE" ? "Enter a discount between 1 and 100%." : "Enter the discount amount.",
    };
  }
  if (d.discountType === "PERCENTAGE" && value > 100) {
    return { ok: false, error: "A percentage discount can't be more than 100%." };
  }
  const maxUses = parseCount(d.maxUses);
  const perUser = parseCount(d.maxUsesPerUser);
  if (Number.isNaN(maxUses) || maxUses === 0 || Number.isNaN(perUser) || perUser === 0) {
    return { ok: false, error: "Usage limits must be whole numbers of at least 1 (or empty for no limit)." };
  }
  if (existing && maxUses != null && maxUses < existing.usedCount) {
    return { ok: false, error: `This code was already used ${existing.usedCount} times, so the limit can't be lower.` };
  }
  const until = endOfLocalDay(d.validUntilDate);
  if (until === null) return { ok: false, error: "Enter the end date as YYYY-MM-DD." };
  if (until && new Date(until).getTime() <= Date.now()) {
    return { ok: false, error: "The end date must be in the future." };
  }
  const body: PromoCodeInput = {
    discountValue: value,
    maxUses,
    maxUsesPerUser: perUser,
    applicableTicketTypeIds: d.ticketTypeIds.length ? d.ticketTypeIds : null,
  };
  if (until) body.validUntil = until;
  if (existing) {
    body.active = d.active;
  } else {
    body.code = code;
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
  NOT_EVENT_ORGANIZER: "Only the event's organisers can manage tickets.",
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
  TICKETING_CONSTRAINT_VIOLATION: "That change conflicts with existing sales. Refresh and try again.",
};

export function setupErrorMessage(err: unknown, fallback = "Couldn't save. Please try again."): string {
  const code = ticketErrorCode(err);
  if (code && SETUP_ERROR_MESSAGES[code]) return SETUP_ERROR_MESSAGES[code];
  return friendlyTicketMessage(err, fallback);
}
