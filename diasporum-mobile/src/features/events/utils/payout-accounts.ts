/**
 * Payout accounts — pure helpers: method / verification labels, field labels,
 * client-side pattern checks against the backend's per-country requirements,
 * and building the AccountCommand (known columns at top level, everything
 * else in bankDetails). The backend re-validates and encrypts.
 */

import type {
  PayoutAccount,
  PayoutAccountCommand,
  PayoutFieldRequirement,
  PayoutMethod,
} from "../types/ticket-types";
import { friendlyTicketMessage, ticketErrorCode } from "./ticket-errors";
import type { StatusTone } from "./ticket-order-state";

export const METHOD_LABELS: Record<PayoutMethod, string> = {
  BANK_ACCOUNT: "Bank account",
  MOBILE_MONEY: "Mobile money",
  OTHER: "Other",
};

/** Fields that map to AccountCommand columns; the rest go in bankDetails. */
const TOP_LEVEL: Record<string, keyof PayoutAccountCommand> = {
  iban: "iban",
  account_number: "accountNumber",
  bank_name: "bankName",
  mobile_money_provider: "mobileMoneyProvider",
  mobile_money_phone: "mobileMoneyPhone",
};

const FALLBACK_LABELS: Record<string, string> = {
  iban: "IBAN",
  account_number: "Account number",
  bank_name: "Bank name",
  mobile_money_provider: "Provider",
  mobile_money_phone: "Phone number",
  sort_code: "Sort code",
  swift_code: "SWIFT/BIC",
  routing_number: "Routing number",
};

export function fieldLabel(req: PayoutFieldRequirement | null, key: string): string {
  const fromServer = req?.fieldLabels?.[key];
  if (typeof fromServer === "string" && fromServer.trim()) return fromServer;
  if (FALLBACK_LABELS[key]) return FALLBACK_LABELS[key];
  const words = key.replace(/_/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * Fields that identify the money account itself (not just a name): they are
 * typed into masked inputs with a Show/Hide toggle so a glance over the
 * shoulder doesn't read an IBAN, and they are never logged or echoed in errors.
 */
export function isSensitiveField(key: string): boolean {
  return /iban|account_number|routing|sort_code|card/i.test(key);
}

/** Numeric keyboards for fields whose pattern is digits-only. */
export function isNumericField(req: PayoutFieldRequirement | null, key: string): boolean {
  const p = req?.fieldPatterns?.[key];
  return typeof p === "string" && /^\^\[0-9\]\{[\d,]+\}\$$/.test(p);
}

function matches(pattern: string | undefined, value: string): boolean {
  if (!pattern) return true;
  try {
    return new RegExp(pattern).test(value);
  } catch {
    return true; // a pattern JS can't parse is left to the server
  }
}

export interface PayoutAccountDraft {
  countryId: string;
  method: PayoutMethod;
  currency: string;
  holder: string;
  /** Requirement field key → value. */
  fields: Record<string, string>;
  /** OTHER method free text. */
  otherDetails: string;
  makeDefault: boolean;
}

export function emptyAccountDraft(countryId: string, currency: string, makeDefault: boolean): PayoutAccountDraft {
  return { countryId, method: "BANK_ACCOUNT", currency, holder: "", fields: {}, otherDetails: "", makeDefault };
}

/** Methods available in a country: the configured ones, then OTHER. */
export function availableMethods(reqs: PayoutFieldRequirement[]): PayoutMethod[] {
  const configured = reqs
    .map((r) => r.payoutMethod)
    .filter((m) => m !== "OTHER");
  return [...configured, "OTHER"];
}

/**
 * Names and providers keep single spaces; codes and numbers ("12-34-56",
 * "GB29 NWBK …", "+251 91 …") lose spaces and dashes so they match the
 * backend's digit patterns. Codes are upper-cased (IBAN, SWIFT).
 */
export function normaliseField(key: string, raw: string): string {
  const v = raw.trim();
  if (key.includes("name") || key.includes("provider")) return v.replace(/\s+/g, " ");
  return v.replace(/[\s-]+/g, "").toUpperCase();
}

export function accountCommand(
  d: PayoutAccountDraft,
  req: PayoutFieldRequirement | null,
  businessAccountId?: string | null,
): { ok: true; body: PayoutAccountCommand } | { ok: false; error: string; field?: string } {
  if (!d.countryId) return { ok: false, error: "Choose the country of the account.", field: "country" };
  const currency = d.currency.trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) return { ok: false, error: "Enter the account's currency, like GBP.", field: "currency" };
  const holder = d.holder.trim();
  if (!holder) return { ok: false, error: "Enter the account holder's name.", field: "holder" };
  if (holder.length > 200) return { ok: false, error: "Keep the name under 200 characters.", field: "holder" };

  const body: PayoutAccountCommand = {
    payoutMethod: d.method,
    countryId: d.countryId,
    currencyCode: currency,
    accountHolderName: holder,
    isDefault: d.makeDefault,
  };
  if (businessAccountId) body.businessAccountId = businessAccountId;

  if (d.method === "OTHER") {
    const details = d.otherDetails.trim();
    if (!details) return { ok: false, error: "Describe how you'd like to be paid.", field: "other" };
    body.otherDetails = { details };
    return { ok: true, body };
  }
  if (!req) return { ok: false, error: "This payout method isn't available in that country." };

  const allowed = [...req.requiredFields, ...req.optionalFields];
  const bankDetails: Record<string, string> = {};
  for (const key of allowed) {
    const value = normaliseField(key, d.fields[key] ?? "");
    const required = req.requiredFields.includes(key);
    if (!value) {
      if (required) return { ok: false, error: `Enter the ${fieldLabel(req, key).toLowerCase()}.`, field: key };
      continue;
    }
    if (!matches(req.fieldPatterns?.[key], value)) {
      return { ok: false, error: `Check the ${fieldLabel(req, key).toLowerCase()}: it doesn't look right.`, field: key };
    }
    const column = TOP_LEVEL[key];
    if (column) (body as unknown as Record<string, string>)[column] = value;
    else bankDetails[key] = value;
  }
  if (Object.keys(bankDetails).length) body.bankDetails = bankDetails;
  return { ok: true, body };
}

// ── Display ─────────────────────────────────────────────────────────────────

export function verificationLabel(status: string): string {
  if (status === "VERIFIED") return "Verified";
  if (status === "REJECTED") return "Rejected";
  return "Awaiting verification";
}

export function verificationTone(status: string): StatusTone {
  if (status === "VERIFIED") return "success";
  if (status === "REJECTED") return "error";
  return "warning";
}

/** One plain sentence about what a verification state means for getting paid. */
export function verificationDetail(status: string, notes?: string | null): string {
  if (status === "VERIFIED") return "Checked and ready to receive payouts.";
  if (status === "REJECTED") {
    return notes
      ? `We couldn't verify this account: ${notes} Add a corrected account to get paid.`
      : "We couldn't verify this account. Add a corrected account to get paid.";
  }
  return "Diasporum is checking this account. You can request a payout once it's verified.";
}

export const DELETE_ACCOUNT_NOTE =
  "Money that was already paid out isn't affected. An account that has had a payout sent to it can't be deleted.";

/** e.g. "Monzo · ****1234" or "Telebirr · ****5678". */
export function accountSummary(a: PayoutAccount): string {
  if (a.payoutMethod === "OTHER") return "Other payment details";
  const name = a.bankName ?? a.mobileMoneyProvider ?? METHOD_LABELS[a.payoutMethod as PayoutMethod] ?? a.payoutMethod;
  const tail = a.iban ?? a.accountNumber ?? a.mobileMoneyPhone ?? "";
  return [name, tail].filter(Boolean).join(" · ");
}

// ── Errors ──────────────────────────────────────────────────────────────────

const ACCOUNT_ERROR_MESSAGES: Record<string, string> = {
  PAYOUT_METHOD_INVALID: "Choose how you'd like to be paid.",
  PAYOUT_COUNTRY_REQUIRED: "Choose the country of the account.",
  CURRENCY_INVALID: "That isn't a recognised currency code.",
  ACCOUNT_HOLDER_REQUIRED: "Enter the account holder's name.",
  PAYOUT_ACCOUNT_FIELDS_INVALID: "Some account details are missing or in the wrong format. Please check them.",
  PAYOUT_METHOD_NOT_SUPPORTED_IN_COUNTRY: "That payout method isn't available in this country.",
  BUSINESS_FINANCE_ROLE_REQUIRED: "Only the business's owner or finance managers can manage its payout accounts.",
  PAYOUT_ACCOUNT_IN_USE: "Payouts were already sent to this account, so it can't be deleted.",
  PAYOUT_ACCOUNT_NOT_FOUND: "This payout account no longer exists.",
  PAYOUT_ENCRYPTION_UNAVAILABLE: "Payout accounts can't be saved right now. Please try again later.",
};

export function accountErrorMessage(err: unknown, fallback = "Couldn't save. Please try again."): string {
  const code = ticketErrorCode(err);
  if (code && ACCOUNT_ERROR_MESSAGES[code]) return ACCOUNT_ERROR_MESSAGES[code];
  return friendlyTicketMessage(err, fallback);
}
