import assert from "node:assert/strict";
import { test } from "node:test";
import { APP_SCHEME, buildEventJsonLd, eventAppLink, eventDescription, eventPath, isEventId, jsonLdString } from "./seo.ts";
import type { PublicEvent } from "./types.ts";

const ID = "6f1c1c0e-5b7e-4c1f-9d57-0a3a1f2b9c11";
const COVER = `https://api.example.com/api/v1/public/events/${ID}/cover`;
const PAGE_URL = `https://diasporum.example/events/${ID}`;

function event(over: Partial<PublicEvent> = {}): PublicEvent {
  return {
    id: ID,
    title: "Habesha Night",
    description: "Live krar and dance.",
    eventMode: "IN_PERSON",
    startsAt: "2026-11-07T19:00:00Z",
    endsAt: "2026-11-07T23:30:00Z",
    timezone: "Europe/London",
    venueName: "The Coronet",
    countryCode: "GB",
    countryName: "United Kingdom",
    coverUrl: COVER,
    categoryKey: "CULTURAL",
    categoryName: "Cultural event",
    organizerName: "Eritrean Community of London",
    organizerIsBusiness: true,
    attending: null,
    updatedAt: null,
    tickets: null,
    ...over,
  };
}

test("event ids must be UUIDs", () => {
  assert.equal(isEventId(ID), true);
  assert.equal(isEventId("ev-1"), false);
  assert.equal(isEventId("../../admin"), false);
});

test("links", () => {
  assert.equal(eventPath(ID), `/events/${ID}`);
  assert.equal(eventAppLink(ID), `${APP_SCHEME}://events/${ID}`);
  assert.equal(APP_SCHEME, "diasporummobile");
});

test("in-person event: Place location, offset dates, no offers when not ticketed", () => {
  const ld = buildEventJsonLd(event(), PAGE_URL);
  assert.equal(ld["@type"], "Event");
  assert.equal(ld.name, "Habesha Night");
  assert.equal(ld.url, PAGE_URL);
  assert.equal(ld.startDate, "2026-11-07T19:00:00+00:00");
  assert.equal(ld.endDate, "2026-11-07T23:30:00+00:00");
  assert.equal(ld.eventStatus, "https://schema.org/EventScheduled");
  assert.equal(ld.eventAttendanceMode, "https://schema.org/OfflineEventAttendanceMode");
  assert.deepEqual(ld.location, {
    "@type": "Place",
    name: "The Coronet",
    address: { "@type": "PostalAddress", addressCountry: "GB" },
  });
  assert.deepEqual(ld.image, [COVER]);
  assert.deepEqual(ld.organizer, { "@type": "Organization", name: "Eritrean Community of London" });
  assert.deepEqual(buildEventJsonLd(event({ organizerIsBusiness: false }), PAGE_URL).organizer, {
    "@type": "Person",
    name: "Eritrean Community of London",
  });
  assert.equal("offers" in ld, false);
});

test("a venue without a known country still gets a usable address", () => {
  const ld = buildEventJsonLd(event({ countryCode: null }), PAGE_URL);
  assert.deepEqual((ld.location as { address: unknown }).address, { "@type": "PostalAddress", name: "The Coronet" });
});

test("dates use the event's zone offset, not the server's", () => {
  const ld = buildEventJsonLd(event({ timezone: "Africa/Addis_Ababa" }), PAGE_URL);
  assert.equal(ld.startDate, "2026-11-07T22:00:00+03:00");
});

test("online event: VirtualLocation at the page URL (the join link is never public)", () => {
  const ld = buildEventJsonLd(event({ eventMode: "ONLINE_EXTERNAL", venueName: null }), PAGE_URL);
  assert.equal(ld.eventAttendanceMode, "https://schema.org/OnlineEventAttendanceMode");
  assert.deepEqual(ld.location, { "@type": "VirtualLocation", url: PAGE_URL });
});

test("offers only for ticketed events; a price range becomes an AggregateOffer; no availability is claimed", () => {
  const single = buildEventJsonLd(event({ tickets: { lowestPrice: 15, highestPrice: 15, currency: "GBP" } }), PAGE_URL);
  assert.deepEqual(single.offers, { "@type": "Offer", url: PAGE_URL, price: "15.00", priceCurrency: "GBP" });
  const range = buildEventJsonLd(event({ tickets: { lowestPrice: 15, highestPrice: 60.5, currency: "EUR" } }), PAGE_URL);
  assert.deepEqual(range.offers, {
    "@type": "AggregateOffer",
    url: PAGE_URL,
    lowPrice: "15.00",
    highPrice: "60.50",
    priceCurrency: "EUR",
  });
  const free = buildEventJsonLd(event({ tickets: { lowestPrice: 0, highestPrice: 0, currency: "GBP" } }), PAGE_URL);
  assert.equal((free.offers as { price: string }).price, "0.00");
  assert.equal("offers" in buildEventJsonLd(event(), PAGE_URL), false);
  assert.equal("availability" in (single.offers as object), false);
});

test("optional fields are omitted rather than emitted empty", () => {
  const ld = buildEventJsonLd(event({ endsAt: null, coverUrl: null, organizerName: null }), PAGE_URL);
  for (const key of ["endDate", "image", "organizer"]) assert.equal(key in ld, false, key);
});

test("jsonLdString cannot break out of its script tag", () => {
  const out = jsonLdString({ name: "</script><script>alert(1)</script>" });
  assert.equal(out.includes("</script>"), false);
  assert.equal(out.includes("<"), false);
  assert.equal(JSON.parse(out).name, "</script><script>alert(1)</script>");
});

test("eventDescription prefers the organiser's text, otherwise states facts", () => {
  assert.equal(eventDescription(event()), "Live krar and dance.");
  const d = eventDescription(event({ description: "" }));
  assert.match(d, /Habesha Night hosted by Eritrean Community of London/);
});
