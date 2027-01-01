import assert from "node:assert/strict";
import { test } from "node:test";
import { eventTime, greeting, initials, longDate, money, plural, shortTime, wholeMoney } from "./format.ts";

const NOW = new Date("2027-01-01T09:30:00Z");

test("money uses the exponent the backend sends", () => {
  assert.equal(money({ amountMinor: 123_450, currencyCode: "GBP", exponent: 2 }), "£1,234.50");
  assert.match(money({ amountMinor: 1_250, currencyCode: "JPY", exponent: 0 }), /1,250$/);
  assert.equal(wholeMoney({ amountMinor: 20_000, currencyCode: "GBP", exponent: 2 }), "£200");
  assert.equal(money({ amountMinor: 100, currencyCode: "??", exponent: 2 }), "1.00 ??");
});

test("numbers read as words", () => {
  assert.equal(plural(1, "order"), "1 order");
  assert.equal(plural(1_200, "enquiry", "enquiries"), "1,200 enquiries");
});

test("times are the viewer's own", () => {
  assert.equal(shortTime("2027-01-01T08:12:00Z", "UTC", NOW), "Today, 08:12");
  assert.equal(shortTime("2026-12-31T21:40:00Z", "UTC", NOW), "Yesterday, 21:40");
  assert.equal(shortTime("2026-12-31T21:40:00Z", "Africa/Addis_Ababa", NOW), "Today, 00:40");
  assert.equal(shortTime("2026-12-30T10:00:00Z", "UTC", NOW), "30 Dec 2026");
  assert.equal(longDate(NOW, "UTC"), "Friday 1 January");
  assert.equal(greeting(NOW, "UTC"), "Good morning");
  assert.equal(greeting(NOW, "Africa/Addis_Ababa"), "Good afternoon");
});

test("an event that ends another day shows only its start", () => {
  assert.equal(eventTime("2027-01-09T11:00:00Z", "2027-01-09T18:00:00Z", "Europe/London"), "Saturday, 11:00 to 18:00");
  assert.equal(eventTime("2027-01-09T20:00:00Z", "2027-01-10T02:00:00Z", "Europe/London"), "Saturday, 20:00");
  assert.equal(eventTime("2027-01-09T20:00:00Z", null, "Europe/London"), "Saturday, 20:00");
});

test("initials come from the first and last word", () => {
  assert.equal(initials("Sheger Market"), "SM");
  assert.equal(initials("Hanna Abebe Tesfaye"), "HT");
  assert.equal(initials("ሰላም"), "ሰላ");
  assert.equal(initials("  "), "?");
});
