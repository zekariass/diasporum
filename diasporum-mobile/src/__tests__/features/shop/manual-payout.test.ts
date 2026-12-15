import {
  buildManualPayoutInput,
  defaultManualCurrency,
  emptyManualPayoutDraft,
  manualCurrencies,
  manualDestinations,
  manualPayoutMethods,
  payoutVerificationLabel,
  withManualDestination,
  type ManualPayoutDraft,
} from "@/features/shop/utils/manual-payout";
import type { PayoutMethod } from "@/features/shop/types/shop-types";

const method = (destinationType: string, providerKey: string, currencyCode: string): PayoutMethod =>
  ({ destinationType, providerKey, providerDisplayName: providerKey, currencyCode });
const METHODS = [
  method("CONNECTED_ACCOUNT", "STRIPE", "GBP"),
  method("BANK_ACCOUNT", "MANUAL_PAYOUT", "ETB"),
  method("BANK_ACCOUNT", "MANUAL_PAYOUT", "USD"),
  method("MOBILE_MONEY", "MANUAL_PAYOUT", "ETB"),
  method("BANK_ACCOUNT", "SOME_BANK_RAIL", "ETB"),
];
const draft = (over: Partial<ManualPayoutDraft>): ManualPayoutDraft => ({
  ...emptyManualPayoutDraft(METHODS, "ETB"), ...over,
});
const ok = (over: Partial<ManualPayoutDraft>) => {
  const built = buildManualPayoutInput(draft(over), METHODS);
  if ("error" in built) throw new Error(built.error);
  return built.input;
};
const err = (over: Partial<ManualPayoutDraft>) => {
  const built = buildManualPayoutInput(draft(over), METHODS);
  return "error" in built ? built.error : null;
};

describe("manual payout methods", () => {
  it("picks out only the manual rail from what the backend offers", () => {
    expect(manualPayoutMethods(METHODS)).toHaveLength(3);
    expect(manualDestinations(METHODS)).toEqual(["BANK_ACCOUNT", "MOBILE_MONEY"]);
    expect(manualDestinations([method("CONNECTED_ACCOUNT", "STRIPE", "GBP")])).toEqual([]);
    expect(manualCurrencies(METHODS, "BANK_ACCOUNT")).toEqual(["ETB", "USD"]);
    expect(manualCurrencies(METHODS, "MOBILE_MONEY")).toEqual(["ETB"]);
  });

  it("defaults the currency to the shop's market currency when the rail pays in it", () => {
    expect(defaultManualCurrency(METHODS, "BANK_ACCOUNT", "usd")).toBe("USD");
    expect(defaultManualCurrency(METHODS, "BANK_ACCOUNT", "ETB")).toBe("ETB");
    expect(defaultManualCurrency(METHODS, "BANK_ACCOUNT", "GBP")).toBe("ETB");
    expect(defaultManualCurrency(METHODS, "BANK_ACCOUNT", null)).toBe("ETB");
    expect(emptyManualPayoutDraft(METHODS, "USD")).toMatchObject({ destinationType: "BANK_ACCOUNT", currencyCode: "USD" });
  });

  it("re-picks the currency when the destination type doesn't pay out in it", () => {
    const bank = draft({ currencyCode: "USD", accountHolderName: "Sara" });
    const mobile = withManualDestination(bank, "MOBILE_MONEY", METHODS, "USD");
    expect(mobile).toMatchObject({ destinationType: "MOBILE_MONEY", currencyCode: "ETB", accountHolderName: "Sara" });
  });
});

describe("manual payout input", () => {
  it("builds a bank account request with the number cleaned up", () => {
    expect(ok({ accountHolderName: " Sara Tesfaye ", bankName: " Commercial Bank ", accountNumber: "gb82 west-1234 5698 7654 32" }))
      .toEqual({
        destinationType: "BANK_ACCOUNT", providerKey: "MANUAL_PAYOUT", currencyCode: "ETB",
        bankName: "Commercial Bank", accountHolderName: "Sara Tesfaye", accountNumber: "GB82WEST12345698765432",
      });
  });

  it("builds a mobile money request without bank fields", () => {
    const input = ok({ destinationType: "MOBILE_MONEY", accountHolderName: "Sara T", mobileMoneyNumber: "+251 (911) 234-567",
      bankName: "left over", accountNumber: "left over 1234" });
    expect(input).toEqual({
      destinationType: "MOBILE_MONEY", providerKey: "MANUAL_PAYOUT", currencyCode: "ETB",
      accountHolderName: "Sara T", mobileMoneyNumber: "+251911234567",
    });
    expect(input).not.toHaveProperty("accountNumber");
    expect(input).not.toHaveProperty("bankName");
  });

  it("explains what's wrong before asking the backend", () => {
    const base = { accountHolderName: "Sara T", bankName: "Commercial Bank", accountNumber: "1000123456789" };
    expect(err({ ...base, accountHolderName: "S" })).toMatch(/account holder/);
    expect(err({ ...base, bankName: "" })).toBe("Enter the name of the bank.");
    expect(err({ ...base, accountNumber: "12" })).toMatch(/account number/);
    expect(err({ ...base, accountNumber: "1234 56$" })).toMatch(/account number/);
    expect(err({ ...base, currencyCode: "GBP" })).toBe("Choose a currency we can pay out in.");
    expect(err({ ...base, destinationType: "MOBILE_MONEY", mobileMoneyNumber: "12345" })).toMatch(/country code/);
    expect(err({ ...base, destinationType: "MOBILE_MONEY", mobileMoneyNumber: "+25191123456789012" })).toMatch(/country code/);
    expect(err(base)).toBeNull();
  });
});

describe("payout verification label", () => {
  it("says an unchecked manual account is waiting for verification", () => {
    expect(payoutVerificationLabel("PENDING_VERIFICATION")).toBe("Waiting for verification");
    expect(payoutVerificationLabel("VERIFIED")).toBe("Verified");
    expect(payoutVerificationLabel("REJECTED")).toBe("Rejected");
    expect(payoutVerificationLabel("SOMETHING_ELSE")).toBe("something else");
  });
});
