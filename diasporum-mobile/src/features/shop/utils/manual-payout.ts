/**
 * "Bank or mobile money payout" form → `RegisterPayoutAccountInput` for the manual payout rail.
 *
 * Mirrors ManualPayoutRail.register so the request is accepted first time: the account holder is
 * 2–140 characters; a bank account also needs a bank name (2–120) and an account number or IBAN
 * (4–34 letters and digits once spaces and dashes are removed); a mobile money wallet needs a
 * number of 7–15 digits with an optional leading +. The backend stores the numbers encrypted and
 * only ever returns a masked label, so the form clears them as soon as the request succeeds.
 */
import type { PayoutMethod, RegisterPayoutAccountInput } from "../types/shop-types";

export const MANUAL_PAYOUT_PROVIDER = "MANUAL_PAYOUT";

export type ManualDestination = "BANK_ACCOUNT" | "MOBILE_MONEY";

export const MANUAL_DESTINATIONS: { key: ManualDestination; label: string }[] = [
  { key: "BANK_ACCOUNT", label: "Bank account" },
  { key: "MOBILE_MONEY", label: "Mobile money" },
];

export interface ManualPayoutDraft {
  destinationType: ManualDestination;
  bankName: string;
  accountHolderName: string;
  accountNumber: string;
  mobileMoneyNumber: string;
  /** ISO 4217, upper-case. */
  currencyCode: string;
}

export const isManualPayoutMethod = (method: Pick<PayoutMethod, "providerKey">): boolean =>
  method.providerKey === MANUAL_PAYOUT_PROVIDER;

/** The manual-rail methods the backend offers for this seller's country. */
export function manualPayoutMethods(methods: readonly PayoutMethod[]): PayoutMethod[] {
  return methods.filter(isManualPayoutMethod);
}

/** Destination types offered on the manual rail, in display order. */
export function manualDestinations(methods: readonly PayoutMethod[]): ManualDestination[] {
  const offered = new Set(manualPayoutMethods(methods).map((m) => m.destinationType));
  return MANUAL_DESTINATIONS.map((d) => d.key).filter((key) => offered.has(key));
}

/** Currencies the manual rail pays out in for `destination`. */
export function manualCurrencies(methods: readonly PayoutMethod[], destination: ManualDestination): string[] {
  return Array.from(new Set(manualPayoutMethods(methods)
    .filter((m) => m.destinationType === destination).map((m) => m.currencyCode)));
}

/** The shop's market currency when the rail pays in it, else the first currency offered. */
export function defaultManualCurrency(
  methods: readonly PayoutMethod[],
  destination: ManualDestination,
  shopCurrency: string | null | undefined,
): string {
  const offered = manualCurrencies(methods, destination);
  const shop = shopCurrency?.trim().toUpperCase();
  return (shop && offered.includes(shop) ? shop : offered[0]) ?? shop ?? "";
}

export function emptyManualPayoutDraft(
  methods: readonly PayoutMethod[],
  shopCurrency: string | null | undefined,
): ManualPayoutDraft {
  const destinationType = manualDestinations(methods)[0] ?? "BANK_ACCOUNT";
  return {
    destinationType, bankName: "", accountHolderName: "", accountNumber: "", mobileMoneyNumber: "",
    currencyCode: defaultManualCurrency(methods, destinationType, shopCurrency),
  };
}

/** Switching destination keeps the entered details of that type and re-picks a currency it supports. */
export function withManualDestination(
  draft: ManualPayoutDraft,
  destinationType: ManualDestination,
  methods: readonly PayoutMethod[],
  shopCurrency: string | null | undefined,
): ManualPayoutDraft {
  const offered = manualCurrencies(methods, destinationType);
  return {
    ...draft, destinationType,
    currencyCode: offered.includes(draft.currencyCode)
      ? draft.currencyCode : defaultManualCurrency(methods, destinationType, shopCurrency),
  };
}

export function buildManualPayoutInput(
  draft: ManualPayoutDraft,
  methods: readonly PayoutMethod[],
): { input: RegisterPayoutAccountInput } | { error: string } {
  const currencyCode = draft.currencyCode.trim().toUpperCase();
  if (!manualCurrencies(methods, draft.destinationType).includes(currencyCode)) {
    return { error: "Choose a currency we can pay out in." };
  }
  const holder = draft.accountHolderName.trim();
  if (holder.length < 2 || holder.length > 140) {
    return { error: "Enter the account holder's name, as it appears on the account." };
  }
  if (draft.destinationType === "BANK_ACCOUNT") {
    const bank = draft.bankName.trim();
    if (bank.length < 2 || bank.length > 120) return { error: "Enter the name of the bank." };
    const account = draft.accountNumber.replace(/[\s-]/g, "").toUpperCase();
    if (!/^[A-Z0-9]{4,34}$/.test(account)) {
      return { error: "That account number doesn't look right. Use 4 to 34 letters and digits (an IBAN works too)." };
    }
    return {
      input: {
        destinationType: "BANK_ACCOUNT", providerKey: MANUAL_PAYOUT_PROVIDER, currencyCode,
        bankName: bank, accountHolderName: holder, accountNumber: account,
      },
    };
  }
  const mobile = draft.mobileMoneyNumber.replace(/[\s()-]/g, "");
  if (!/^\+?[0-9]{7,15}$/.test(mobile)) {
    return { error: "That mobile money number doesn't look right. Use the full number with country code, for example +251911234567." };
  }
  return {
    input: {
      destinationType: "MOBILE_MONEY", providerKey: MANUAL_PAYOUT_PROVIDER, currencyCode,
      accountHolderName: holder, mobileMoneyNumber: mobile,
    },
  };
}

/** A manual account's state in words: it is used for payouts only once a person at Diasporum has checked it. */
export function payoutVerificationLabel(status: string): string {
  switch (status) {
    case "VERIFIED": return "Verified";
    case "PENDING_VERIFICATION": case "PENDING": case "UNVERIFIED": return "Waiting for verification";
    case "REJECTED": return "Rejected";
    case "EXPIRED": return "Expired";
    default: return status.replaceAll("_", " ").toLowerCase();
  }
}
