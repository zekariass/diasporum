import assert from "node:assert/strict";
import { test } from "node:test";
import { fromLocal, timezones, toLocal, zoneName } from "./event-time.ts";

test("what is typed is the clock where the event is", () => {
  assert.equal(fromLocal("2027-01-09T11:00", "Europe/London"), "2027-01-09T11:00:00.000Z");
  assert.equal(fromLocal("2027-07-09T11:00", "Europe/London"), "2027-07-09T10:00:00.000Z");
  assert.equal(fromLocal("2027-01-09T00:30", "Africa/Addis_Ababa"), "2027-01-08T21:30:00.000Z");
  assert.equal(fromLocal("2027-01-08T20:00", "America/Los_Angeles"), "2027-01-09T04:00:00.000Z");
});

test("the days the clocks change", () => {
  // London, 28 March 2027: 01:00 becomes 02:00. 31 October: 02:00 becomes 01:00.
  assert.equal(fromLocal("2027-03-28T00:59", "Europe/London"), "2027-03-28T00:59:00.000Z");
  assert.equal(fromLocal("2027-03-28T02:00", "Europe/London"), "2027-03-28T01:00:00.000Z");
  assert.equal(fromLocal("2027-10-31T03:00", "Europe/London"), "2027-10-31T03:00:00.000Z");
});

test("the field shows the same time again", () => {
  for (const zone of ["Europe/London", "Africa/Addis_Ababa", "America/New_York", "Asia/Kathmandu", "UTC"]) {
    for (const typed of ["2027-01-09T00:00", "2027-07-31T23:59", "2028-02-29T12:30"]) {
      assert.equal(toLocal(fromLocal(typed, zone), zone), typed, `${typed} ${zone}`);
    }
  }
  assert.equal(toLocal(null, "UTC"), "");
});

test("impossible dates are refused", () => {
  for (const typed of ["", "2027-02-30T10:00", "2027-13-01T10:00", "2027-01-01T24:00", "2027-01-01T10:60", "2027-01-01", "x2027-01-01T10:00"]) {
    assert.equal(fromLocal(typed, "UTC"), null, typed);
  }
});

test("timezone names and the list to choose from", () => {
  assert.equal(zoneName("Europe/London"), "London");
  assert.equal(zoneName("America/Argentina/Buenos_Aires"), "Buenos Aires");
  assert.equal(zoneName("UTC"), "UTC");
  const all = timezones("Africa/Asmera", "Europe/London");
  assert.ok(all.includes("UTC") && all.includes("Africa/Asmera"));
  assert.equal(all.filter((z) => z === "Europe/London").length, 1);
});
