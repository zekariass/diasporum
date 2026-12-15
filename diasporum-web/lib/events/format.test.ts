import assert from "node:assert/strict";
import { test } from "node:test";
import {
  attendeesLabel,
  cardDate,
  dateTimeRange,
  excerpt,
  isoWithOffset,
  safeZone,
  ticketLabel,
  whereLabel,
  zoneLabel,
} from "./format.ts";

test("safeZone falls back to UTC for missing or unknown zones", () => {
  assert.equal(safeZone("Europe/London"), "Europe/London");
  assert.equal(safeZone("Not/AZone"), "UTC");
  assert.equal(safeZone(""), "UTC");
  assert.equal(safeZone(null), "UTC");
});

test("times are shown in the event's own zone with its label", () => {
  // 19:00Z in November: London is on GMT, Addis Ababa is UTC+3, New York is on EST.
  assert.equal(cardDate("2026-11-07T19:00:00Z", "Europe/London"), "Sat, 7 Nov · 7:00 PM GMT");
  assert.match(cardDate("2026-11-07T19:00:00Z", "Africa/Addis_Ababa"), /^Sat, 7 Nov · 10:00 PM GMT\+3$/);
  assert.match(cardDate("2026-11-07T19:00:00Z", "America/New_York"), /^Sat, 7 Nov · 2:00 PM (EST|GMT-5)$/);
});

test("zone label follows daylight saving", () => {
  assert.match(zoneLabel("2026-07-07T19:00:00Z", "Europe/London"), /BST|GMT\+1/);
  assert.equal(zoneLabel("2026-11-07T19:00:00Z", "Europe/London"), "GMT");
});

test("an event across midnight shows both dates", () => {
  assert.equal(dateTimeRange("2026-11-07T19:00:00Z", "2026-11-07T23:30:00Z", "Europe/London"), "Sat, 7 Nov, 7:00 PM – 11:30 PM GMT");
  assert.equal(
    dateTimeRange("2026-11-07T19:00:00Z", "2026-11-08T01:00:00Z", "Europe/London"),
    "Sat, 7 Nov, 7:00 PM – Sun, 8 Nov, 1:00 AM GMT",
  );
  assert.equal(dateTimeRange("2026-11-07T19:00:00Z", null, "Europe/London"), "Sat, 7 Nov, 7:00 PM GMT");
});

test("the end of a late event is judged in the event's zone, not UTC", () => {
  // 23:30Z is already 02:30 the next day in Addis Ababa.
  assert.match(
    dateTimeRange("2026-11-07T19:00:00Z", "2026-11-07T23:30:00Z", "Africa/Addis_Ababa"),
    /^Sat, 7 Nov, 10:00 PM – Sun, 8 Nov, 2:30 AM GMT\+3$/,
  );
});

test("isoWithOffset carries the zone's UTC offset at that instant", () => {
  assert.equal(isoWithOffset("2026-11-07T19:00:00Z", "Europe/London"), "2026-11-07T19:00:00+00:00");
  assert.equal(isoWithOffset("2026-07-07T19:00:00Z", "Europe/London"), "2026-07-07T20:00:00+01:00");
  assert.equal(isoWithOffset("2026-11-07T19:00:00Z", "Africa/Addis_Ababa"), "2026-11-07T22:00:00+03:00");
  assert.equal(isoWithOffset("2026-11-07T19:00:00Z", "America/New_York"), "2026-11-07T14:00:00-05:00");
  assert.equal(isoWithOffset("2026-11-07T19:00:00Z", "Asia/Kolkata"), "2026-11-08T00:30:00+05:30");
  assert.equal(isoWithOffset("2026-11-07T19:00:00Z", "bogus"), "2026-11-07T19:00:00+00:00");
});

test("ticketLabel", () => {
  assert.equal(ticketLabel(null), null);
  assert.equal(ticketLabel({ lowestPrice: 15, highestPrice: 60.5, currency: "GBP" }), "Tickets from £15.00");
  assert.equal(ticketLabel({ lowestPrice: 15, highestPrice: 15, currency: "GBP" }), "Tickets £15.00");
  assert.equal(ticketLabel({ lowestPrice: 0, highestPrice: 0, currency: "GBP" }), "Free tickets");
  assert.equal(ticketLabel({ lowestPrice: 0, highestPrice: 20, currency: "EUR" }), "Free and paid tickets");
  assert.equal(ticketLabel({ lowestPrice: 9.5, highestPrice: 20, currency: "ZZZ" }), "Tickets from ZZZ 9.50");
});

test("whereLabel", () => {
  const base = { eventMode: "IN_PERSON" as const, venueName: null, countryName: null };
  assert.equal(whereLabel({ ...base, eventMode: "ONLINE_EXTERNAL" }), "Online event");
  assert.equal(whereLabel(base), "In person");
  assert.equal(whereLabel({ ...base, venueName: "Meskel Hall", countryName: "Germany" }), "Meskel Hall, Germany");
  assert.equal(whereLabel({ ...base, venueName: "Germany", countryName: "germany" }), "Germany");
});

test("attendeesLabel hides zero and unknown counts", () => {
  assert.equal(attendeesLabel(null), null);
  assert.equal(attendeesLabel(0), null);
  assert.equal(attendeesLabel(48), "48 going");
  assert.equal(attendeesLabel(1500), "1.5k going");
});

test("excerpt collapses whitespace and cuts at a word", () => {
  assert.equal(excerpt("  Hello\n\n  world  "), "Hello world");
  const long = "word ".repeat(100);
  const out = excerpt(long, 50);
  assert.ok(out.length <= 50);
  assert.ok(out.endsWith("…"));
  assert.ok(!out.includes("wor…"));
});
