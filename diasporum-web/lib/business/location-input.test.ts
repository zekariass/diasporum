import assert from "node:assert/strict";
import { test } from "node:test";
import { addressText, buildLocationInput, draftFromLocation, hoursLines, locationName, parseLocationDraft, parsePosition, type LocationDraft } from "./location-input.ts";
import type { BusinessLocation } from "./types.ts";

const day = (dayOfWeek: number, openTime: string | null, closeTime: string | null) => ({ dayOfWeek, openTime, closeTime, closed: openTime === null });
const stored: BusinessLocation = {
  id: "00000000-0000-4000-8000-000000000001", locationName: "Main shop", phone: null, primary: true, active: true, timezone: "Europe/London",
  address: { addressLine1: "1 High Street", addressLine2: null, city: "London", region: null, postalCode: "E1 1AA", formattedAddress: null, latitude: 51.5, longitude: -0.12 },
  hours: [...[1, 2, 3, 4, 5].map((d) => day(d, "09:00:00", "19:00:00")), day(6, "10:00:00", "18:00:00"), day(7, null, null)],
};
const start = draftFromLocation(stored, "UTC");

function built(draft: LocationDraft, from: BusinessLocation | null = stored) {
  const result = buildLocationInput(draft, from);
  assert.ok(result.ok, result.ok ? "" : result.error);
  return result.input as { address: Record<string, unknown>; hours: unknown[]; primary: boolean; active: boolean };
}

test("days with the same hours share a line", () => {
  assert.deepEqual(hoursLines(stored.hours), [
    { days: "Monday to Friday", text: "09:00 to 19:00" }, { days: "Saturday", text: "10:00 to 18:00" }, { days: "Sunday", text: "Closed" },
  ]);
  assert.deepEqual(hoursLines([1, 2, 3, 4, 5, 6, 7].map((d) => day(d, "00:00:00", "00:00:00"))), [{ days: "Every day", text: "Open 24 hours" }]);
  assert.deepEqual(hoursLines([day(6, "18:00:00", "02:00:00"), day(7, "18:00:00", "02:00:00")]), [
    { days: "Monday to Friday", text: "Closed" }, { days: "Saturday and Sunday", text: "18:00 to 02:00" },
  ]);
  assert.deepEqual(hoursLines([]), []);
});

test("a location reads by its name, city and address", () => {
  assert.equal(locationName(stored), "Main shop");
  assert.equal(locationName({ ...stored, locationName: null }), "London");
  assert.equal(addressText(stored), "1 High Street, London, E1 1AA");
});

test("the map position is only sent when it changed", () => {
  assert.equal("latitude" in built(start).address, false);
  assert.deepEqual([built({ ...start, position: "51.6, -0.2" }).address.latitude, built({ ...start, position: "51.6, -0.2" }).address.longitude], [51.6, -0.2]);
  assert.equal(built({ ...start, position: "" }).address.clearCoordinates, true);
  assert.equal("clearCoordinates" in built({ ...start, position: "" }, null).address, false);
  assert.deepEqual(parsePosition("(51.50722, -0.1275)"), { latitude: 51.50722, longitude: -0.1275 });
  for (const text of ["51.5", "95, 10", "10, 190", "High Street 5"]) assert.equal(parsePosition(text), null, text);
});

test("opening hours can be left out, and a hidden location isn't the main one", () => {
  assert.deepEqual(built({ ...start, withHours: false }).hours, []);
  assert.deepEqual(built(start).hours[6], { dayOfWeek: 7, closed: true, openTime: null, closeTime: null });
  assert.deepEqual([built({ ...start, visible: false }).active, built({ ...start, visible: false }).primary], [false, false]);
});

test("what is missing or wrong is said", () => {
  const problem = (change: Partial<LocationDraft>) => {
    const result = buildLocationInput({ ...start, ...change }, stored);
    return result.ok ? null : result.error;
  };
  assert.equal(problem({ line1: "", city: " " }), "Add a street or a city.");
  assert.equal(problem({ timezone: "Mars/Base" }), "Choose the timezone of this location.");
  assert.match(problem({ position: "here" }) ?? "", /two numbers/);
  assert.equal(problem({ days: start.days.map((d, i) => (i === 1 ? { ...d, to: "" } : d)) }), "Say when you open and close on Tuesday.");
});

test("only a whole form is read", () => {
  assert.deepEqual(parseLocationDraft({ ...start, extra: 1 }), start);
  assert.equal(parseLocationDraft({ ...start, days: start.days.slice(1) }), null);
  assert.equal(parseLocationDraft({ ...start, main: "yes" }), null);
});
