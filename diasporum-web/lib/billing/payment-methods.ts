/**
 * Wording and checks for the payment methods page. Type-only imports: unit-tested directly
 * by Node's test runner.
 */
import type { CountryPaymentMethods, LocalPlatform, PaymentMethodsView, TransferAccount } from "./types";

export const PLATFORMS: { key: LocalPlatform; label: string; store: string }[] = [
  { key: "IOS", label: "iPhone and iPad", store: "App Store" },
  { key: "ANDROID", label: "Android", store: "Google Play" },
];

export const MANUAL_TRANSFER = "BANK_TRANSFER";
export const MAX_ACCOUNTS = 10;

/** What a member on this platform pays with, given what is really set up. */
export function platformSummary(country: CountryPaymentMethods, platform: LocalPlatform): string {
  if (!country.localPaymentPlatforms.includes(platform)) {
    return `${PLATFORMS.find((p) => p.key === platform)!.store} only`;
  }
  const ready = country.methods.filter((m) => m.ready).map((m) => m.displayName);
  return ready.length > 0 ? ready.join(" or ") : "nothing, because no method is ready";
}

/** What stops members of this country from paying, or slows it down, most serious first. */
export function countryWarnings(country: CountryPaymentMethods, view: PaymentMethodsView, hasAdPrice: boolean): string[] {
  const own = country.localPaymentPlatforms.length > 0;
  const manual = country.methods.find((m) => m.providerKey === MANUAL_TRANSFER);
  const warnings: string[] = [];
  if (own && !country.methods.some((m) => m.ready)) {
    warnings.push(`Members in ${country.name} can't pay in the app: no method is ready where the app store is switched off.`);
  }
  if (country.localPaymentPlatforms.length < PLATFORMS.length && !view.storeReady) {
    warnings.push("App store payments aren't set up on the server yet, so members can't buy where they are used.");
  }
  if (own && manual?.active && country.accounts.length === 0) {
    warnings.push("Manual transfer is on, but there is no account to pay into. Add one below.");
  }
  if (own && manual?.active && !view.transferCheckReady) {
    warnings.push("Transfers aren't checked automatically: the server has no veritas.et key. Each one waits in payment proofs.");
  }
  if (own && !hasAdPrice) {
    warnings.push(`${country.name} has no ad price per 1,000 views of its own, so boosts use the global price and its currency. Add one in ad pricing.`);
  }
  return warnings;
}

export type Checked<T> = { ok: true; value: T } | { ok: false; error: string };

/** The accounts typed in the editor. Rows left completely empty are dropped. */
export function checkAccounts(raw: string, checkedBanks: readonly string[]): Checked<TransferAccount[]> {
  let rows: unknown;
  try {
    rows = JSON.parse(raw);
  } catch {
    rows = null;
  }
  if (!Array.isArray(rows)) return { ok: false, error: "The accounts couldn't be read. Reload the page." };
  const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const accounts = rows
    .map((r: Record<string, unknown>) => ({
      bank: text(r?.bank) || null,
      bankName: text(r?.bankName),
      accountName: text(r?.accountName),
      accountNumber: text(r?.accountNumber),
    }))
    .filter((a) => a.bank || a.bankName || a.accountName || a.accountNumber);
  if (accounts.length > MAX_ACCOUNTS) return { ok: false, error: `Add at most ${MAX_ACCOUNTS} accounts.` };
  for (const a of accounts) {
    if (a.bank && !checkedBanks.includes(a.bank)) return { ok: false, error: "Choose a bank from the list." };
    if (!a.bank && !a.bankName) return { ok: false, error: "Give every account a bank." };
    if (!a.accountName) return { ok: false, error: "Enter the account holder's name for every account." };
    if (a.accountNumber.replace(/\D/g, "").length < 4) return { ok: false, error: "Enter the full number for every account." };
  }
  const banks = accounts.flatMap((a) => (a.bank ? [a.bank] : []));
  if (new Set(banks).size < banks.length) return { ok: false, error: MESSAGES.BILLING_ACCOUNT_BANK_REPEATED };
  return { ok: true, value: accounts };
}

const MESSAGES: Record<string, string> = {
  BILLING_PLATFORM_INVALID: "Choose iPhone and iPad, Android, or both.",
  BILLING_ACCOUNTS_INVALID: "Check the accounts: each needs a bank, the holder's name and the full number.",
  BILLING_ACCOUNT_BANK_REPEATED: "Use each bank only once: a member's receipt is matched to the account of the bank they chose.",
  BILLING_COUNTRY_HAS_NO_OWN_METHODS: "This country has no payment methods of its own.",
  BILLING_COUNTRY_NOT_CONFIGURED: "This country has no billing settings yet, so it can't be changed here.",
  PLATFORM_ADMIN_REQUIRED: "Your account no longer has platform-admin access.",
};

export function paymentMethodsError(code: string, message: string): string {
  return MESSAGES[code] ?? `${message} (${code})`;
}
