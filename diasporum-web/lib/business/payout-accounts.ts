import { plural } from "./format.ts";
import type { StatusLook } from "./labels.ts";
import { payoutReason } from "./money.ts";
import { isUuid } from "./paths.ts";
import type { EventPayoutAccount, PayoutFields, PayoutMethod, ShopPayoutAccount } from "./types.ts";

/**
 * Where a shop's and an event's money goes. Account numbers are only ever sent on: the backend stores
 * them encrypted and gives them back masked, and nothing here puts them into a message.
 */

type Failed = { ok: false; error: string };
type Result<T> = ({ ok: true } & T) | Failed;

const fail = (error: string): Failed => ({ ok: false, error });
const BROKEN = "Something is off with this page. Reload it and try again.";

/** Accounts Dyaspor's own team pays by hand; the only ones typed in here. */
const BY_HAND = "MANUAL_PAYOUT";
const STRIPE = "CONNECTED_ACCOUNT";

export const KINDS: Readonly<Record<string, string>> = { BANK_ACCOUNT: "Bank account", MOBILE_MONEY: "Mobile money", OTHER: "Something else" };

// ---------------------------------------------------------------- the shop's

/** Bank account and mobile money, each with the currencies it can be paid in. */
export function shopAccountKinds(methods: readonly PayoutMethod[]): { kind: string; currencies: string[] }[] {
  return ["BANK_ACCOUNT", "MOBILE_MONEY"]
    .map((kind) => ({
      kind, currencies: [...new Set(methods.filter((m) => m.providerKey === BY_HAND && m.destinationType === kind).map((m) => m.currencyCode))],
    }))
    .filter((k) => k.currencies.length > 0);
}

/** The payment company whose own page sets the seller up, and whether that is still to do. */
export function hostedSetup(methods: readonly PayoutMethod[], accounts: readonly ShopPayoutAccount[]): { name: string; started: boolean } | null {
  const method = methods.find((m) => m.destinationType === STRIPE);
  if (!method) return null;
  const account = accounts.find((a) => a.destinationType === STRIPE && a.providerKey === method.providerKey);
  const closed = account && (account.onboardingStatus === "COMPLETE" || ["REJECTED", "SUSPENDED"].includes(account.verificationStatus));
  return closed ? null : { name: method.providerDisplayName, started: account !== undefined };
}

/** The seller hasn't filled in the payment company's page to the end. */
const isOpen = (a: ShopPayoutAccount) => a.destinationType === STRIPE && a.onboardingStatus === "NOT_STARTED";

/** An account the payment company holds, whose state is worth asking for again. */
export const unfinished = (accounts: readonly ShopPayoutAccount[]) => accounts.some((a) => a.destinationType === STRIPE && !a.eligibleForPayout);

export function shopAccountStatus(a: ShopPayoutAccount): StatusLook {
  if (a.eligibleForPayout) return { label: "Ready", tone: "green" };
  if (a.verificationStatus === "REJECTED") return { label: "Turned down", tone: "red" };
  if (isOpen(a)) return { label: "Not finished", tone: "amber" };
  return a.verificationStatus === "PENDING_VERIFICATION" ? { label: "Being checked", tone: "amber" } : { label: "Not ready", tone: "amber" };
}

/** What keeps an account from being paid to, or null when nothing does. `needs`: how many details the payment company asks for, when known. */
export function shopAccountNote(a: ShopPayoutAccount, needs = 0): string | null {
  if (a.eligibleForPayout) return null;
  const waiting = a.verificationStatus === "PENDING_VERIFICATION";
  if (a.destinationType !== STRIPE && waiting) return "Dyaspor checks a new account before the first payout.";
  if (a.destinationType === STRIPE && (needs > 0 || (isOpen(a) && waiting))) return `${a.providerDisplayName} still needs ${needs > 0 ? plural(needs, "detail") : "details"} from you.`;
  return payoutReason(a.ineligibleReason) ?? "It can't receive payouts yet. Contact support.";
}

export interface ShopAccountDraft {
  kind: string;
  currency: string;
  holder: string;
  bank: string;
  /** Account number, IBAN or mobile money number. */
  number: string;
}

/** Same rules as the backend's ManualPayoutRail. */
export function shopAccountInput(form: unknown, methods: readonly PayoutMethod[]): Result<{ input: Record<string, string> }> {
  const f = texts(form, ["kind", "currency", "holder", "bank", "number"]);
  const offered = f && shopAccountKinds(methods).find((k) => k.kind === f.kind);
  if (!f || !offered) return fail(BROKEN);
  if (!offered.currencies.includes(f.currency)) return fail("Choose a currency.");
  if (f.holder.length < 2 || f.holder.length > 140) return fail("Write the name on the account.");
  const input = { destinationType: f.kind, providerKey: BY_HAND, currencyCode: f.currency, accountHolderName: f.holder };
  if (f.kind === "MOBILE_MONEY") {
    const mobileMoneyNumber = f.number.replace(/[\s()-]/g, "");
    if (!/^\+?[0-9]{7,15}$/.test(mobileMoneyNumber)) return fail("Check the mobile money number. Write it with the country code, such as +251911234567.");
    return { ok: true, input: { ...input, mobileMoneyNumber } };
  }
  if (f.bank.length < 2 || f.bank.length > 120) return fail("Write the name of the bank.");
  const accountNumber = f.number.replace(/[\s-]/g, "").toUpperCase();
  if (!/^[A-Z0-9]{4,34}$/.test(accountNumber)) return fail("Check the account number. It has 4 to 34 letters and digits. An IBAN works too.");
  return { ok: true, input: { ...input, bankName: f.bank, accountNumber } };
}

// ---------------------------------------------------------------- for ticket sales

const COLUMNS: Readonly<Record<string, string>> = {
  iban: "iban", account_number: "accountNumber", bank_name: "bankName", mobile_money_provider: "mobileMoneyProvider", mobile_money_phone: "mobileMoneyPhone",
};
const LABELS: Readonly<Record<string, string>> = {
  iban: "IBAN", account_number: "Account number", bank_name: "Bank name", mobile_money_provider: "Provider", mobile_money_phone: "Phone number",
  sort_code: "Sort code", swift_code: "SWIFT/BIC", routing_number: "Routing number",
};

export function fieldLabel({ fieldLabels }: PayoutFields, key: string): string {
  const given = fieldLabels[key];
  if (typeof given === "string" && given.trim()) return given;
  const words = key.replaceAll("_", " ");
  return LABELS[key] ?? words.charAt(0).toUpperCase() + words.slice(1);
}

/** What a country's accounts can be; "something else" is always possible. */
export const ticketAccountKinds = (fields: readonly PayoutFields[]) =>
  [...fields.map((f) => f.payoutMethod).filter((m) => m === "BANK_ACCOUNT" || m === "MOBILE_MONEY"), "OTHER"];

export interface TicketAccountDraft {
  countryId: string;
  kind: string;
  currency: string;
  holder: string;
  /** By the field keys of the country. */
  fields: Record<string, string>;
  other: string;
  first: boolean;
}

/** Codes lose their spaces and dashes. Names, and a PIX key, which can be an email address, stay as typed. */
function clean(key: string, text: string): string {
  const value = text.trim();
  if (/name|provider|pix/.test(key)) return value.replace(/\s+/g, " ");
  return value.replace(key.includes("phone") ? /[\s()-]+/g : /[\s-]+/g, "").toUpperCase();
}

function fits(pattern: unknown, value: string): boolean {
  if (typeof pattern !== "string") return true;
  try {
    return new RegExp(`^(?:${pattern})$`).test(value);
  } catch {
    return true; // One that only the backend understands.
  }
}

/** `countryFields` are those of the chosen country, from the backend. */
export function ticketAccountInput(form: unknown, countryFields: readonly PayoutFields[], businessAccountId: string | null): Result<{ input: Record<string, unknown> }> {
  const f = texts(form, ["countryId", "kind", "currency", "holder", "other"]);
  const { fields: typed, first } = (form ?? {}) as Record<string, unknown>;
  if (!f || typeof typed !== "object" || typed === null || typeof first !== "boolean") return fail(BROKEN);
  if (!isUuid(f.countryId)) return fail("Choose the country of the account.");
  if (!/^[A-Z]{3}$/.test(f.currency)) return fail("Choose the currency of the account.");
  if (!f.holder || f.holder.length > 200) return fail("Write the name on the account.");
  const input: Record<string, unknown> = {
    businessAccountId, payoutMethod: f.kind, countryId: f.countryId, currencyCode: f.currency, accountHolderName: f.holder, isDefault: first,
  };
  if (f.kind === "OTHER") {
    if (!f.other || f.other.length > 1000) return fail("Describe how you want to be paid, in up to 1,000 characters.");
    return { ok: true, input: { ...input, otherDetails: { details: f.other } } };
  }
  const wanted = countryFields.find((c) => c.payoutMethod === f.kind);
  if (!wanted) return fail("This isn't possible in that country. Choose another way to be paid.");
  const bankDetails: Record<string, string> = {};
  for (const key of [...wanted.requiredFields, ...wanted.optionalFields]) {
    const raw = (typed as Record<string, unknown>)[key];
    const value = typeof raw === "string" ? clean(key, raw) : "";
    const label = fieldLabel(wanted, key);
    if (!value) {
      if (wanted.requiredFields.includes(key)) return fail(`Fill in: ${label}.`);
      continue;
    }
    if (value.length > 200 || !fits(wanted.fieldPatterns[key], value)) return fail(`This doesn't look right: ${label}. Check it and try again.`);
    if (COLUMNS[key]) input[COLUMNS[key]] = value;
    else bankDetails[key] = value;
  }
  return { ok: true, input: { ...input, bankDetails } };
}

export function ticketAccountStatus({ verificationStatus }: Pick<EventPayoutAccount, "verificationStatus">): StatusLook {
  if (verificationStatus === "VERIFIED") return { label: "Ready", tone: "green" };
  return verificationStatus === "REJECTED" ? { label: "Turned down", tone: "red" } : { label: "Being checked", tone: "amber" };
}

/** The named texts of a form that came from the browser, or null when one is missing. */
function texts<K extends string>(form: unknown, keys: readonly K[]): Record<K, string> | null {
  if (typeof form !== "object" || form === null) return null;
  const f = form as Record<string, unknown>;
  if (keys.some((key) => typeof f[key] !== "string")) return null;
  return Object.fromEntries(keys.map((key) => [key, (f[key] as string).trim()])) as Record<K, string>;
}

export interface CurrencyChoice {
  code: string;
  name: string;
}

/** Every currency, by name. Made on the server, so that all browsers show the same list. */
export function currencyChoices(): CurrencyChoice[] {
  const names = new Intl.DisplayNames("en", { type: "currency" });
  return Intl.supportedValuesOf("currency")
    .map((code) => ({ code, name: `${names.of(code)} (${code})` }))
    .sort((a, b) => a.name.localeCompare(b.name, "en"));
}
