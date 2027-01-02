import assert from "node:assert/strict";
import { test } from "node:test";
import {
  codeOfEvent, codeOfShop, codeRules, codeStatus, codeTab, discountInput, draftFromPromo, exampleOrder, gives, newCode, openTab, promoInput,
  takesOff, ticketChoices, usableText, usedText, whenText, worksFor, type CodeDraft,
} from "./codes.ts";
import type { DiscountCode, PromoCode, TicketType } from "./types.ts";

const now = new Date("2027-01-02T12:00:00Z");
const discount = (change: Partial<DiscountCode>): DiscountCode => ({
  id: "d1", code: "GENNA10", discountType: "PERCENTAGE", discountValue: 10, currencyCode: null, minimumOrderAmountMinor: null,
  totalUsageLimit: null, perUserUsageLimit: null, startsAt: "2026-12-18T00:00:00Z", endsAt: "2027-01-10T23:59:59.999Z", status: "ACTIVE",
  redemptionCount: 0, ...change,
});
const promo = (change: Partial<PromoCode>): PromoCode => ({
  id: "p1", code: "CHURCH15", discountType: "PERCENTAGE", discountValue: 15, currencyCode: null, maxUses: 40, usedCount: 4, maxUsesPerUser: 1,
  applicableTicketTypeIds: null, validFrom: "2026-12-23T09:30:00Z", validUntil: "2027-01-08T18:00:00Z", active: true, ...change,
});
const type = (id: string, change: Partial<TicketType> = {}) => ({ id, name: id, active: true, ...change }) as TicketType;
const draft = (change: Partial<CodeDraft>): CodeDraft => ({ ...newCode([], "Europe/London", now), code: "sheger15", value: "15", ends: "2027-01-31", ...change });
const shopInput = (change: Partial<CodeDraft>, currencyCode = "GBP") => discountInput(draft(change), { currencyCode, timezone: "Europe/London", now });
const errorOf = (r: { ok: boolean }) => (r as { error?: string }).error;
const inputOf = (r: { ok: boolean }) => (r as { input?: Record<string, unknown> }).input;

test("a code stands under the tab that says what it is doing", () => {
  const tab = (change: Partial<DiscountCode>, closed = false) => codeTab(codeOfShop(discount(change)), now, closed);
  assert.equal(tab({}), "ACTIVE");
  assert.equal(tab({ status: "PAUSED" }), "PAUSED");
  assert.equal(tab({ startsAt: "2027-01-15T00:00:00Z", endsAt: "2027-01-20T00:00:00Z" }), "SOON");
  assert.equal(tab({ status: "CANCELLED" }), "ENDED");
  assert.equal(tab({ endsAt: "2026-12-31T00:00:00Z", status: "PAUSED" }), "ENDED");
  assert.equal(tab({ totalUsageLimit: 5, redemptionCount: 5 }), "ENDED");
  assert.equal(tab({}, true), "ENDED");
  assert.equal(codeStatus(codeOfShop(discount({ totalUsageLimit: 5, redemptionCount: 5 })), now).label, "All used");
  assert.equal(codeStatus(codeOfShop(discount({ totalUsageLimit: 5, redemptionCount: 5, status: "CANCELLED" })), now).label, "Ended");
  assert.equal(codeTab(codeOfEvent(promo({ active: false })), now), "PAUSED");
});

test("the open code decides the tab, then the address, then where there are codes", () => {
  assert.equal(openTab("ENDED", "PAUSED", ["ACTIVE"]), "ENDED");
  assert.equal(openTab(null, "PAUSED", ["ACTIVE"]), "PAUSED");
  assert.equal(openTab(null, "nonsense", ["ENDED", "SOON"]), "SOON");
  assert.equal(openTab(null, "", []), "ACTIVE");
});

test("codes read in plain words", () => {
  const five = codeOfShop(discount({ discountType: "FIXED_AMOUNT", discountValue: 500, currencyCode: "GBP" }));
  assert.equal(gives(five), "£5.00 off");
  assert.equal(gives(codeOfEvent(promo({ discountType: "FIXED_AMOUNT", discountValue: 5, currencyCode: "GBP" }))), "£5.00 off each ticket");
  assert.equal(gives(codeOfShop(discount({ discountValue: 12.5 }))), "12.5% off");
  assert.equal(gives(codeOfShop(discount({ discountType: "FREE_SHIPPING", discountValue: null }))), "Free delivery");
  const when = (change: Partial<DiscountCode>, closed = false) => whenText(codeOfShop(discount(change)), "Europe/London", now, closed);
  assert.equal(when({}), "Until 10 January");
  // Midnight is the end of the day before; another year is written out.
  assert.equal(when({ endsAt: "2028-01-11T00:00:00Z" }), "Until 10 January 2028");
  assert.equal(when({ startsAt: "2027-01-15T00:00:00Z", endsAt: "2027-01-20T00:00:00Z" }), "Starts 15 January");
  assert.equal(when({ endsAt: "2026-11-30T23:59:59.999Z" }), "Ended 30 November 2026");
  assert.equal(when({ status: "CANCELLED" }), "Ended early");
  assert.equal(when({ totalUsageLimit: 5, redemptionCount: 5 }), "Used 5 of 5");
  assert.equal(when({}, true), "Ended with the event");
  assert.equal(whenText(codeOfEvent(promo({ validUntil: null })), "Europe/London", now), "No end date");
  assert.equal(usedText(five), "Not used yet");
  assert.equal(usedText({ ...five, used: 1 }), "Used 1 time");
  assert.equal(usableText(0), "No code can be used right now");
  assert.equal(usableText(1), "1 code can be used right now");
  assert.deepEqual(codeRules(codeOfShop(discount({ totalUsageLimit: 50 })), { label: "Smallest order", text: "None" }, "Europe/London", now).map((r) => r.text),
    ["10% off", "None", "50", "No limit", "18 December 2026", "10 January"]);
  assert.equal(worksFor(null, [type("Adult")]), "All tickets");
  assert.equal(worksFor(["Adult", "gone"], [type("Adult"), type("Child")]), "Adult");
});

test("a shop code is sent with whole days on the seller's clock and amounts in minor units", () => {
  assert.deepEqual(inputOf(shopInput({ kind: "FIXED_AMOUNT", value: "7,50", minimum: "25", limit: "100", starts: "2027-06-01", ends: "2027-06-01" })), {
    code: "SHEGER15", discountType: "FIXED_AMOUNT", discountValue: 750, currencyCode: "GBP", minimumOrderAmountMinor: 2500,
    totalUsageLimit: 100, perUserUsageLimit: null, startsAt: "2027-05-31T23:00:00.000Z", endsAt: "2027-06-01T22:59:59.999Z",
  });
  assert.equal(inputOf(shopInput({ kind: "FREE_SHIPPING", value: "ignored" }))?.discountValue, null);
  assert.equal(inputOf(shopInput({ value: "12.5", minimum: "0" }))?.discountValue, 12.5);
  // A code that ends today still works today.
  assert.equal(shopInput({ ends: "2027-01-02" }).ok, true);
});

test("what is wrong with a shop code is said before it is sent", () => {
  assert.equal(errorOf(shopInput({ code: "AB" })), "Use at least 3 letters or numbers for the code, with no spaces.");
  assert.equal(errorOf(shopInput({ code: "TWO WORDS" })), "Use at least 3 letters or numbers for the code, with no spaces.");
  for (const value of ["", "0", "0.5", "101", "ten"]) assert.equal(errorOf(shopInput({ value })), "Enter a percentage from 1 to 100.", value);
  assert.equal(errorOf(shopInput({ kind: "FIXED_AMOUNT", value: "0" })), "Enter how much money the code takes off.");
  assert.equal(errorOf(shopInput({ kind: "FIXED_AMOUNT", value: "5.50" }, "JPY")), "Enter how much money the code takes off, as a whole number.");
  assert.match(errorOf(shopInput({ minimum: "a lot" }))!, /smallest order/);
  assert.equal(errorOf(shopInput({ perBuyer: "1.5" })), "Enter the uses as a whole number, or leave them empty.");
  assert.equal(errorOf(shopInput({ ends: "" })), "Choose when the code starts and ends.");
  assert.equal(errorOf(shopInput({ starts: "2027-01-20", ends: "2027-01-19" })), "The end date must be after the start date.");
  assert.equal(errorOf(shopInput({ starts: "2026-12-01", ends: "2027-01-01" })), "The end date has already passed.");
  assert.equal(errorOf(shopInput({ kind: "GIFT" })), "Choose what the code gives.");
  assert.equal(discountInput({ code: 5 }, { currencyCode: "GBP", timezone: "UTC", now }).ok, false);
});

test("changing a promo code keeps what wasn't touched and can take limits away", () => {
  const types = [type("adult"), type("child"), type("old", { active: false })];
  const event = { types, currencyCode: "GBP", timezone: "Europe/London", now };
  const stored = promo({});
  const start = draftFromPromo(stored, ticketChoices(types, stored).map((t) => t.id), "Europe/London");
  assert.deepEqual(start, { code: "CHURCH15", kind: "PERCENTAGE", value: "15", minimum: "", tickets: ["adult", "child"], limit: "40", perBuyer: "1", starts: "2026-12-23", ends: "2027-01-08" });
  const save = (change: Partial<CodeDraft>, old = stored) => promoInput({ ...start, ...change }, { ...event, stored: old });
  assert.deepEqual(inputOf(save({})), {
    discountValue: 15, maxUses: 40, maxUsesPerUser: 1, applicableTicketTypeIds: null, validFrom: stored.validFrom, validUntil: stored.validUntil,
  });
  const loose = inputOf(save({ limit: "", perBuyer: "", ends: "", tickets: ["child", "stranger"] }));
  assert.deepEqual([loose?.maxUses, loose?.maxUsesPerUser, loose?.validUntil, loose?.applicableTicketTypeIds], [null, null, null, ["child"]]);
  assert.equal(errorOf(save({ limit: "3" })), "This code was already used 4 times. Enter 4 or more.");
  assert.equal(errorOf(save({ tickets: [] })), "Choose at least one ticket.");
  // An end that passed is only a problem when it is newly chosen.
  const over = promo({ validUntil: "2026-12-30T12:00:00Z" });
  assert.equal(save({ ends: "2026-12-30", limit: "50" }, over).ok, true);
  assert.equal(errorOf(save({ ends: "2026-12-29" }, over)), "The end date has already passed.");
});

test("a new promo code takes whole units off and remembers a ticket that is off sale", () => {
  const types = [type("adult"), type("old", { active: false })];
  const make = promoInput(draft({ code: "5", kind: "FIXED_AMOUNT", value: "5.50", tickets: ["adult"], ends: "" }), { stored: null, types, currencyCode: "GBP", timezone: "UTC", now });
  assert.equal(errorOf(make), "Use at least 2 letters or numbers for the code, with no spaces.");
  const good = inputOf(promoInput(draft({ kind: "FIXED_AMOUNT", value: "5.50", tickets: ["adult"], ends: "" }), { stored: null, types, currencyCode: "GBP", timezone: "UTC", now }));
  assert.deepEqual([good?.code, good?.discountType, good?.discountValue, good?.applicableTicketTypeIds, good?.validUntil], ["SHEGER15", "FIXED_AMOUNT", 5.5, null, null]);
  assert.equal(promoInput(draft({ kind: "FREE_SHIPPING" }), { stored: null, types, currencyCode: "GBP", timezone: "UTC", now }).ok, false);
  assert.deepEqual(ticketChoices(types, null).map((t) => t.id), ["adult"]);
  assert.deepEqual(ticketChoices(types, promo({ applicableTicketTypeIds: ["old"] })).map((t) => t.id), ["adult", "old"]);
});

test("the example shows a price the code really changes", () => {
  const pounds = (amountMinor: number) => ({ amountMinor, currencyCode: "GBP", exponent: 2 });
  assert.equal(takesOff({ kind: "PERCENTAGE", value: "15" }, pounds(5000)), 750);
  assert.equal(takesOff({ kind: "PERCENTAGE", value: "" }, pounds(5000)), 0);
  assert.equal(takesOff({ kind: "FIXED_AMOUNT", value: "20" }, pounds(1200)), 1200);
  assert.equal(takesOff({ kind: "FREE_SHIPPING", value: "" }, pounds(1200)), 0);
  assert.deepEqual(exampleOrder({ kind: "PERCENTAGE", value: "15", minimum: "75" }, "GBP"), pounds(7500));
  assert.deepEqual(exampleOrder({ kind: "FIXED_AMOUNT", value: "100", minimum: "" }, "ETB"), { amountMinor: 40000, currencyCode: "ETB", exponent: 2 });
  assert.equal(exampleOrder({ kind: "PERCENTAGE", value: "", minimum: "" }, "JPY").amountMinor, 5000);
});
