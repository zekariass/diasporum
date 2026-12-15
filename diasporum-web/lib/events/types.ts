/**
 * Public events — the shape the web pages work with, normalised from the backend's public,
 * unauthenticated read-only API (`GET /api/v1/public/events[/{id}]`, documented in
 * diasporum-backend/docs/events/public-api.md). That API only ever returns events the organiser
 * opted to make public (published, not cancelled) and a deliberately limited set of fields.
 */

export type EventMode = "IN_PERSON" | "ONLINE_EXTERNAL";

export interface PublicEventTickets {
  /** Cheapest and dearest active ticket type, in major units (15.5 = 15.50). `0` = free. */
  lowestPrice: number;
  highestPrice: number;
  /** ISO 4217 currency code, e.g. "EUR". */
  currency: string;
}

export interface PublicEvent {
  id: string;
  title: string;
  /** Full text on the detail endpoint; a short plain-text summary on list items. */
  description: string;
  eventMode: EventMode;
  /** ISO-8601 UTC instants. */
  startsAt: string;
  endsAt: string | null;
  /** IANA zone the organiser entered the event in, e.g. "Europe/Berlin". */
  timezone: string;
  /** In-person events only. */
  venueName: string | null;
  /** ISO 3166-1 alpha-2, upper case. */
  countryCode: string | null;
  countryName: string | null;
  /** Absolute URL of the cover (the API redirects it to a short-lived signed image), or null. */
  coverUrl: string | null;
  categoryKey: string | null;
  categoryName: string | null;
  organizerName: string | null;
  organizerIsBusiness: boolean;
  /** People expected, a count only. */
  attending: number | null;
  /** When the event last changed (ISO-8601 UTC), for the sitemap; null from an older API. */
  updatedAt: string | null;
  /** Non-null only for ticketed events that state a price range. */
  tickets: PublicEventTickets | null;
}

export interface PublicEventsPage {
  items: PublicEvent[];
  /** Pass back as `cursor` for the next page; null on the last one. */
  nextCursor: string | null;
}

/**
 * Result of a fetch. `unavailable` means the API could not be reached or answered with an
 * error: pages show an honest "can't load events right now" state and are never filled with
 * placeholder data.
 */
export type Loaded<T> = { status: "ok"; data: T } | { status: "not-found" } | { status: "unavailable" };

/** A list fetch has no "not found": it either works or is unavailable. */
export type Listed<T> = Exclude<Loaded<T>, { status: "not-found" }>;
