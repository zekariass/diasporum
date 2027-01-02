import assert from "node:assert/strict";
import { test } from "node:test";
import {
  fieldLabel, hostedSetup, shopAccountInput, shopAccountKinds, shopAccountNote, shopAccountStatus, ticketAccountInput, ticketAccountKinds, ticketAccountStatus, unfinished,
} from "./payout-accounts.ts";
import type { PayoutFields, PayoutMethod, ShopPayoutAccount } from "./types.ts";

const method = (destinationType: string, providerKey: string, currencyCode: string): PayoutMethod => ({ destinationType, providerKey, providerDisplayName: providerKey, currencyCode });
const methods = [
  method("CONNECTED_ACCOUNT", "STRIPE", "GBP"), method("BANK_ACCOUNT", "MANUAL_PAYOUT", "ETB"), method("BANK_ACCOUNT", "MANUAL_PAYOUT", "USD"),
  method("MOBILE_MONEY", "MANUAL_PAYOUT", "ETB"), method("BANK_ACCOUNT", "OTHERPAY", "EUR"),
];
const account = (more: Partial<ShopPayoutAccount>) => ({
  destinationType: "CONNECTED_ACCOUNT", providerKey: "STRIPE", verificationStatus: "PENDING_VERIFICATION", onboardingStatus: "NOT_STARTED",
  eligibleForPayout: false, ineligibleReason: "ACCOUNT_PENDING_VERIFICATION", ...more,
}) as ShopPayoutAccount;
const bank = { kind: "BANK_ACCOUNT", currency: "ETB", holder: "Abeba Kebede", bank: "Example Bank", number: "1000-1234 5678" };

test("a shop offers the accounts Dyaspor can pay", () => {
  assert.deepEqual(shopAccountKinds(methods), [{ kind: "BANK_ACCOUNT", currencies: ["ETB", "USD"] }, { kind: "MOBILE_MONEY", currencies: ["ETB"] }]);
  assert.deepEqual(shopAccountKinds([]), []);
});

test("Stripe is offered until it is set up", () => {
  assert.deepEqual(hostedSetup(methods, []), { name: "STRIPE", started: false });
  assert.deepEqual(hostedSetup(methods, [account({})]), { name: "STRIPE", started: true });
  assert.deepEqual(hostedSetup(methods, [account({ onboardingStatus: "IN_PROGRESS", ineligibleReason: "ACCOUNT_RESTRICTED" })]), { name: "STRIPE", started: true });
  assert.equal(hostedSetup(methods, [account({ onboardingStatus: "IN_PROGRESS", verificationStatus: "REJECTED" })]), null);
  assert.equal(hostedSetup(methods, [account({ onboardingStatus: "COMPLETE", eligibleForPayout: true, ineligibleReason: null })]), null);
  assert.equal(hostedSetup(methods.slice(1), []), null);
  assert.equal(unfinished([account({})]), true);
  assert.equal(unfinished([account({ destinationType: "BANK_ACCOUNT" })]), false);
});

test("an account says how it stands", () => {
  assert.equal(shopAccountStatus(account({})).label, "Not finished");
  assert.equal(shopAccountStatus(account({ destinationType: "BANK_ACCOUNT", onboardingStatus: "COMPLETE" })).label, "Being checked");
  assert.equal(shopAccountStatus(account({ verificationStatus: "REJECTED" })).label, "Turned down");
  assert.equal(shopAccountStatus(account({ onboardingStatus: "IN_PROGRESS" })).label, "Being checked");
  assert.equal(shopAccountStatus(account({ eligibleForPayout: true })).label, "Ready");
  assert.match(shopAccountNote(account({ providerDisplayName: "Stripe" })) ?? "", /^Stripe still needs/);
  assert.match(shopAccountNote(account({ onboardingStatus: "IN_PROGRESS" })) ?? "", /being checked/);
  assert.equal(shopAccountNote(account({ providerDisplayName: "Stripe", onboardingStatus: "IN_PROGRESS", verificationStatus: "RESTRICTED" }), 1), "Stripe still needs 1 detail from you.");
  assert.match(shopAccountNote(account({ destinationType: "BANK_ACCOUNT" })) ?? "", /Dyaspor checks/);
  assert.equal(shopAccountNote(account({ eligibleForPayout: true }), 2), null);
  assert.equal(ticketAccountStatus({ verificationStatus: "PENDING" }).label, "Being checked");
  assert.equal(ticketAccountStatus({ verificationStatus: "VERIFIED" }).label, "Ready");
});

test("a shop's account is sent the way the backend wants it", () => {
  assert.deepEqual(shopAccountInput(bank, methods), { ok: true, input: {
    destinationType: "BANK_ACCOUNT", providerKey: "MANUAL_PAYOUT", currencyCode: "ETB", accountHolderName: "Abeba Kebede", bankName: "Example Bank", accountNumber: "100012345678",
  } });
  const phone = shopAccountInput({ ...bank, kind: "MOBILE_MONEY", number: "+251 (911) 23-45-67" }, methods);
  assert.deepEqual(phone.ok && [phone.input.mobileMoneyNumber, phone.input.bankName], ["+251911234567", undefined]);
  for (const wrong of [
    { currency: "GBP" }, { holder: "A" }, { bank: "" }, { number: "12" }, { number: "12/34567" }, { kind: "CONNECTED_ACCOUNT" }, { kind: "MOBILE_MONEY", number: "12ab" }, { number: 5 },
  ]) assert.equal(shopAccountInput({ ...bank, ...wrong }, methods).ok, false, JSON.stringify(wrong));
  assert.equal(shopAccountInput(null, methods).ok, false);
});

test("a wrong account number is not repeated in the message", () => {
  const result = shopAccountInput({ ...bank, number: "9876/5432" }, methods);
  assert.ok(!result.ok && !result.error.includes("9876"));
});

const country = "11111111-1111-4111-8111-111111111111";
const uk: PayoutFields = {
  payoutMethod: "BANK_ACCOUNT", requiredFields: ["sort_code", "account_number"], optionalFields: ["iban", "branch_name"],
  fieldLabels: { sort_code: "Sort Code" }, fieldPatterns: { sort_code: "^[0-9]{6}$", account_number: "^[0-9]{8}$" },
};
const ticket = { countryId: country, kind: "BANK_ACCOUNT", currency: "GBP", holder: "Gala Org", fields: { sort_code: "12-34-56", account_number: "1234 5678" }, other: "", first: true };

test("an account for tickets follows the fields of its country", () => {
  assert.deepEqual(ticketAccountKinds([uk]), ["BANK_ACCOUNT", "OTHER"]);
  assert.equal(fieldLabel(uk, "sort_code"), "Sort Code");
  assert.equal(fieldLabel(uk, "account_number"), "Account number");
  assert.equal(fieldLabel(uk, "branch_name"), "Branch name");
  assert.deepEqual(ticketAccountInput(ticket, [uk], "b"), { ok: true, input: {
    businessAccountId: "b", payoutMethod: "BANK_ACCOUNT", countryId: country, currencyCode: "GBP", accountHolderName: "Gala Org", isDefault: true,
    accountNumber: "12345678", bankDetails: { sort_code: "123456" },
  } });
  // Fields of another country are left out.
  const extra = ticketAccountInput({ ...ticket, fields: { ...ticket.fields, clabe: "1" } }, [uk], null);
  assert.ok(extra.ok && !JSON.stringify(extra.input).includes("clabe"));
  for (const wrong of [
    { countryId: "x" }, { currency: "pounds" }, { holder: " " }, { fields: { sort_code: "123456" } }, { fields: { ...ticket.fields, sort_code: "12345" } },
    { kind: "MOBILE_MONEY" }, { kind: "OTHER" }, { fields: null }, { first: "yes" },
  ]) assert.equal(ticketAccountInput({ ...ticket, ...wrong }, [uk], null).ok, false, JSON.stringify(wrong));
  const other = ticketAccountInput({ ...ticket, kind: "OTHER", other: "PayPal" }, [uk], null);
  assert.deepEqual(other.ok && other.input.otherDetails, { details: "PayPal" });
});

test("a PIX key and a phone number keep what they need", () => {
  const brazil: PayoutFields = { payoutMethod: "BANK_ACCOUNT", requiredFields: ["pix_key"], optionalFields: [], fieldLabels: {}, fieldPatterns: {} };
  const pix = ticketAccountInput({ ...ticket, fields: { pix_key: "gala-org@example.com" } }, [brazil], null);
  assert.deepEqual(pix.ok && pix.input.bankDetails, { pix_key: "gala-org@example.com" });
  const ethiopia: PayoutFields = {
    payoutMethod: "MOBILE_MONEY", requiredFields: ["mobile_money_provider", "mobile_money_phone"], optionalFields: [], fieldLabels: {},
    fieldPatterns: { mobile_money_phone: "^(\\+251|0)?[79][0-9]{8}$" },
  };
  const phone = ticketAccountInput({ ...ticket, kind: "MOBILE_MONEY", fields: { mobile_money_provider: "Telebirr", mobile_money_phone: "+251 (911) 234-567" } }, [ethiopia], null);
  assert.deepEqual(phone.ok && [phone.input.mobileMoneyProvider, phone.input.mobileMoneyPhone], ["Telebirr", "+251911234567"]);
});
