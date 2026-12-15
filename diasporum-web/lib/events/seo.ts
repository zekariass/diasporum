import { excerpt, isoWithOffset, safeZone, whereLabel } from "./format.ts";
import type { PublicEvent } from "./types.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Event ids are UUIDs; anything else is a 404 without a backend call. */
export function isEventId(value: string): boolean {
  return UUID.test(value);
}

export function eventPath(id: string): string {
  return `/events/${id}`;
}

/** Custom scheme registered by the mobile app (`scheme` in diasporum-mobile/app.json). */
export const APP_SCHEME = "diasporummobile";

/** Opens the event inside the installed app; the page itself is the fallback when it is not. */
export function eventAppLink(id: string): string {
  return `${APP_SCHEME}://events/${encodeURIComponent(id)}`;
}

/** `<`-escaped JSON for an inline `application/ld+json` script (prevents `</script>` breakouts). */
export function jsonLdString(data: unknown): string {
  return JSON.stringify(data).replace(/[<\u2028\u2029]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);
}

/** Meta description: the organiser's text when there is some, otherwise a factual line. */
export function eventDescription(event: PublicEvent): string {
  if (event.description) return excerpt(event.description, 160);
  const who = event.organizerName ? ` hosted by ${event.organizerName}` : "";
  return excerpt(`${event.title}${who} — ${whereLabel(event)}. Find out more and get the Diasporum app.`, 160);
}

type Json = Record<string, unknown>;

/**
 * schema.org/Event for the detail page. `url` is the absolute canonical URL of the page.
 * Rules: dates carry the event's own UTC offset; `offers` appears only for ticketed events that
 * state a price range and currency (no `availability`: the public API says nothing about stock);
 * the organiser's private join link is never published (the API does not even send it).
 */
export function buildEventJsonLd(event: PublicEvent, url: string): Json {
  const zone = safeZone(event.timezone);
  const online = event.eventMode === "ONLINE_EXTERNAL";

  const location: Json = online
    ? { "@type": "VirtualLocation", url }
    : {
        "@type": "Place",
        name: event.venueName ?? whereLabel(event),
        address: {
          "@type": "PostalAddress",
          ...(event.countryCode ? { addressCountry: event.countryCode } : {}),
          ...(!event.countryCode ? { name: event.venueName ?? whereLabel(event) } : {}),
        },
      };

  const ld: Json = {
    "@context": "https://schema.org",
    "@type": "Event",
    name: event.title,
    description: eventDescription(event),
    url,
    startDate: isoWithOffset(event.startsAt, zone),
    ...(event.endsAt ? { endDate: isoWithOffset(event.endsAt, zone) } : {}),
    eventStatus: "https://schema.org/EventScheduled",
    eventAttendanceMode: online
      ? "https://schema.org/OnlineEventAttendanceMode"
      : "https://schema.org/OfflineEventAttendanceMode",
    location,
    ...(event.coverUrl ? { image: [event.coverUrl] } : {}),
    ...(event.organizerName
      ? { organizer: { "@type": event.organizerIsBusiness ? "Organization" : "Person", name: event.organizerName } }
      : {}),
  };

  const t = event.tickets;
  if (t) {
    ld.offers =
      t.lowestPrice === t.highestPrice
        ? { "@type": "Offer", url, price: t.lowestPrice.toFixed(2), priceCurrency: t.currency }
        : {
            "@type": "AggregateOffer",
            url,
            lowPrice: t.lowestPrice.toFixed(2),
            highPrice: t.highestPrice.toFixed(2),
            priceCurrency: t.currency,
          };
  }
  return ld;
}
