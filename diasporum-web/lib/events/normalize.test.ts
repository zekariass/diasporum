import assert from "node:assert/strict";
import { test } from "node:test";
import { normalizeEvent, normalizePage, resolveCoverUrl } from "./normalize.ts";

const ID = "6f1c1c0e-5b7e-4c1f-9d57-0a3a1f2b9c11";
const ORIGIN = "https://api.diasporum.example/api/v1";

const card = {
  id: ID,
  title: " Coffee ceremony ",
  summary: "Plain text.",
  category: { id: "c1", key: "workshop", name: "Workshop" },
  startsAt: "2026-12-17T12:16:00Z",
  endsAt: "2026-12-17T14:16:00Z",
  timezone: "Europe/Berlin",
  eventMode: "IN_PERSON",
  venueName: "Meskel Hall",
  country: { id: "k1", name: "Germany", iso2: "de" },
  coverImageUrl: `/api/v1/public/events/${ID}/cover`,
  organizerName: "Aster Organiser",
  organizerIsBusiness: false,
  ticketed: true,
  tickets: { lowestPrice: 15, highestPrice: 60.5, currency: "eur" },
  attendeeCount: 12,
  updatedAt: "2026-12-16T09:30:00Z",
  somethingNew: "ignored",
};

test("a list card maps to the web shape", () => {
  const e = normalizeEvent(card, ORIGIN);
  assert.deepEqual(e, {
    id: ID,
    title: "Coffee ceremony",
    description: "Plain text.",
    eventMode: "IN_PERSON",
    startsAt: "2026-12-17T12:16:00Z",
    endsAt: "2026-12-17T14:16:00Z",
    timezone: "Europe/Berlin",
    venueName: "Meskel Hall",
    countryCode: "DE",
    countryName: "Germany",
    coverUrl: `https://api.diasporum.example/api/v1/public/events/${ID}/cover`,
    categoryKey: "WORKSHOP",
    categoryName: "Workshop",
    organizerName: "Aster Organiser",
    organizerIsBusiness: false,
    attending: 12,
    updatedAt: "2026-12-16T09:30:00Z",
    tickets: { lowestPrice: 15, highestPrice: 60.5, currency: "EUR" },
  });
});

test("the detail payload's description wins over a summary", () => {
  const e = normalizeEvent({ ...card, summary: undefined, description: "Line one\nLine two" }, ORIGIN);
  assert.equal(e?.description, "Line one\nLine two");
});

test("nulls from the API stay empty, never invented", () => {
  const e = normalizeEvent(
    { id: ID, title: "T", startsAt: "2026-12-17T12:16:00Z", eventMode: "ONLINE_EXTERNAL", endsAt: null, venueName: null, coverImageUrl: null, ticketed: false, tickets: null, attendeeCount: 0 },
    ORIGIN,
  );
  assert.ok(e);
  assert.equal(e.endsAt, null);
  assert.equal(e.venueName, null);
  assert.equal(e.coverUrl, null);
  assert.equal(e.tickets, null);
  assert.equal(e.timezone, "UTC");
  assert.equal(e.eventMode, "ONLINE_EXTERNAL");
  assert.equal(e.organizerName, null);
  assert.equal(e.countryCode, null);
});

test("unusable events are dropped", () => {
  assert.equal(normalizeEvent(null), null);
  assert.equal(normalizeEvent("x"), null);
  assert.equal(normalizeEvent({ id: ID, title: "No start" }), null);
  assert.equal(normalizeEvent({ id: ID, title: "Bad start", startsAt: "soon" }), null);
  assert.equal(normalizeEvent({ title: "No id", startsAt: "2026-12-17T12:16:00Z" }), null);
  assert.equal(normalizeEvent({ id: ID, title: "  ", startsAt: "2026-12-17T12:16:00Z" }), null);
});

test("ticket info needs ticketed=true plus a sane range and currency", () => {
  const base = { id: ID, title: "T", startsAt: "2026-12-17T12:16:00Z" };
  const t = (over: object) => normalizeEvent({ ...base, ticketed: true, tickets: { lowestPrice: 5, highestPrice: 5, currency: "GBP", ...over } }, ORIGIN)?.tickets;
  assert.deepEqual(t({}), { lowestPrice: 5, highestPrice: 5, currency: "GBP" });
  assert.equal(t({ currency: "pounds" }), null);
  assert.equal(t({ lowestPrice: -1 }), null);
  assert.equal(t({ lowestPrice: 9, highestPrice: 5 }), null);
  assert.equal(normalizeEvent({ ...base, ticketed: false, tickets: { lowestPrice: 5, highestPrice: 5, currency: "GBP" } })?.tickets, null);
});

test("cover URLs: relative paths resolve against the API origin, hostile ones are dropped", () => {
  assert.equal(resolveCoverUrl("/api/v1/public/events/x/cover", "http://localhost:8080/api/v1"), "http://localhost:8080/api/v1/public/events/x/cover");
  assert.equal(resolveCoverUrl("/api/v1/x", null), null);
  assert.equal(resolveCoverUrl("//evil.example/a.jpg", ORIGIN), null);
  assert.equal(resolveCoverUrl("https://media.example.com/a.jpg", null), "https://media.example.com/a.jpg");
  assert.equal(resolveCoverUrl("http://media.example.com/a.jpg", ORIGIN), null);
  assert.equal(resolveCoverUrl("javascript:alert(1)", ORIGIN), null);
  assert.equal(resolveCoverUrl("data:image/png;base64,AAAA", ORIGIN), null);
  assert.equal(resolveCoverUrl("/x", "javascript:alert(1)"), null);
  assert.equal(resolveCoverUrl(undefined, ORIGIN), null);
});

test("a page keeps good items, skips bad ones and passes the cursor on", () => {
  const p = normalizePage({ items: [card, { nope: true }], nextCursor: "abc" }, ORIGIN);
  assert.equal(p.items.length, 1);
  assert.equal(p.nextCursor, "abc");
  assert.equal(normalizePage({ items: [], nextCursor: null }).nextCursor, null);
  assert.deepEqual(normalizePage("garbage").items, []);
  assert.deepEqual(normalizePage(null), { items: [], nextCursor: null });
});
