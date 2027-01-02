import assert from "node:assert/strict";
import { test } from "node:test";
import { buildEventInput, draftFromEvent, parseEventDraft, type EventDraft } from "./event-input.ts";
import type { EventDetail } from "./types.ts";

const ID = (n: number) => `0b6f7a0e-1c2d-4e3f-8a9b-0c1d2e3f4a5${n}`;
const now = new Date("2027-01-01T12:00:00Z");
const fresh = (): EventDraft => ({
  ...draftFromEvent(null, { timezone: "Europe/London", communityId: ID(1) }),
  title: " Genna ", description: "Join us", categoryId: ID(2), place: "Town hall", starts: "2027-01-09T11:00", ends: "2027-01-09T18:00",
});
const stored: EventDetail = {
  event: {
    id: ID(0), countryId: ID(9), communityId: ID(1), visibilityScope: "COUNTRY", businessAccountId: null, categoryId: ID(2), title: "Genna",
    description: "Join us", eventMode: "IN_PERSON", startsAt: "2027-01-09T11:00:30Z", endsAt: "2027-01-09T18:00:00Z", timezone: "Europe/London",
    locationName: "Town hall", externalUrl: null, capacity: 50, status: "PUBLISHED", cancelledAt: null, coverMediaId: ID(3), publicListing: true,
  },
  category: null, counts: { going: 0, interested: 0, waitlisted: 0, attending: 0 }, canManage: true, soldOut: false, communityName: "Here", tickets: null,
  targetCommunities: [],
};
const from = (change: Partial<EventDraft>, event = stored) => buildEventInput({ ...draftFromEvent(event, { timezone: "UTC", communityId: "" }), ...change }, event, now);
const input = (r: ReturnType<typeof buildEventInput>) => {
  assert.ok(r.ok, r.ok ? "" : r.error);
  return r.input;
};
const error = (r: ReturnType<typeof buildEventInput>) => (r.ok ? "" : r.error);

test("a new event is sent whole", () => {
  assert.deepEqual(input(buildEventInput(fresh(), null, now)), {
    title: "Genna", description: "Join us", categoryId: ID(2), eventMode: "IN_PERSON", visibilityScope: "COMMUNITY", timezone: "Europe/London", capacity: null,
    locationName: "Town hall", communityId: ID(1), communityIds: null, startsAt: "2027-01-09T11:00:00.000Z", endsAt: "2027-01-09T18:00:00.000Z",
    publicListing: false, coverMediaId: null,
  });
});

test("a new event needs its details", () => {
  const cases: [Partial<EventDraft>, RegExp][] = [
    [{ title: " " }, /title/], [{ description: "" }, /Describe/], [{ categoryId: "" }, /category/], [{ communityId: "" }, /community/],
    [{ starts: "" }, /starts/], [{ starts: "2026-12-31T10:00" }, /future/], [{ ends: "2027-01-09T11:00" }, /end after/], [{ ends: "2027-02-30T10:00" }, /complete/],
    [{ place: "" }, /where/], [{ mode: "ONLINE_EXTERNAL", link: "example.com" }, /https/], [{ capacity: "0" }, /limit/], [{ capacity: "2.5" }, /limit/],
    [{ audience: "EVERYONE" }, /who can see/], [{ audience: "SELECTED_COMMUNITIES" }, /at least one/], [{ timezone: "Nowhere" }, /timezone/], [{ cover: "x" }, /photo/],
  ];
  for (const [change, message] of cases) assert.match(error(buildEventInput({ ...fresh(), ...change }, null, now)), message);
});

test("the website needs a whole country", () => {
  const on = (audience: string) => input(buildEventInput({ ...fresh(), audience, onWebsite: true }, null, now)).publicListing;
  assert.equal(on("COUNTRY"), true);
  assert.equal(on("ORIGIN"), false);
});

test("saving without changes sends nothing, not even a time with seconds", () => {
  assert.deepEqual(input(from({})), {});
});

test("only what changed is sent", () => {
  assert.deepEqual(input(from({ title: "New", capacity: "60", cover: "" })), { title: "New", capacity: 60, clearCover: true });
  assert.deepEqual(input(from({ ends: "" })), { clearEndsAt: true });
  assert.deepEqual(input(from({ starts: "2027-01-09T12:00" })), { startsAt: "2027-01-09T12:00:00.000Z" });
  assert.deepEqual(input(from({ audience: "ORIGIN" })), { visibilityScope: "ORIGIN" });
  assert.deepEqual(input(from({ onWebsite: false })), { publicListing: false });
  assert.deepEqual(input(from({ audience: "SELECTED_COMMUNITIES", communityIds: [ID(4), ID(4)] })), { visibilityScope: "SELECTED_COMMUNITIES", communityIds: [ID(4)] });
});

test("another timezone moves the event: the clock times stay as typed", () => {
  assert.deepEqual(input(from({ timezone: "Africa/Addis_Ababa" })), {
    timezone: "Africa/Addis_Ababa", startsAt: "2027-01-09T08:00:00.000Z", endsAt: "2027-01-09T15:00:00.000Z",
  });
});

test("chosen communities are only sent when they changed", () => {
  const chosen = { ...stored, event: { ...stored.event, visibilityScope: "SELECTED_COMMUNITIES", publicListing: false }, targetCommunities: [{ id: ID(1), name: "a" }, { id: ID(4), name: "b" }] };
  assert.deepEqual(input(from({ communityIds: [ID(4), ID(1)] }, chosen)), {});
  assert.deepEqual(input(from({ communityIds: [ID(4)] }, chosen)), { communityIds: [ID(4)] });
});

test("a limit can't be taken away", () => {
  assert.match(error(from({ capacity: "" })), /not taken away/);
});

test("once it has started only the words, the cover and a higher limit change", () => {
  const begun = { ...stored, event: { ...stored.event, startsAt: "2026-12-31T11:00:00Z" } };
  assert.deepEqual(input(from({ title: "New", capacity: "80", place: "Elsewhere", starts: "2027-03-01T10:00" }, begun)), { title: "New", capacity: 80 });
  assert.match(error(from({ capacity: "40" }, begun)), /only go up/);
  // A draft from last week can still be moved, but not to the past.
  const draft = { ...begun, event: { ...begun.event, status: "DRAFT", endsAt: null } };
  assert.deepEqual(input(from({ starts: "2027-03-01T10:00" }, draft)), { startsAt: "2027-03-01T10:00:00.000Z" });
  assert.match(error(from({ starts: "2026-12-30T10:00" }, draft)), /future/);
  assert.deepEqual(input(from({ title: "New" }, draft)), { title: "New" });
});

test("anything but the form is refused", () => {
  assert.deepEqual(parseEventDraft({ ...fresh(), extra: 1 }), fresh());
  for (const bad of [null, "x", {}, { ...fresh(), title: 1 }, { ...fresh(), mode: "ONLINE_VOICE" }, { ...fresh(), communityIds: ["../x"] }, { ...fresh(), onWebsite: "yes" }]) {
    assert.equal(parseEventDraft(bad), null);
  }
});
