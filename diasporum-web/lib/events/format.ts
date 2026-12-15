import type { PublicEvent, PublicEventTickets } from "./types.ts";

const LOCALE = "en-GB";

/** A valid IANA zone, or "UTC" when the organiser's value is missing or unknown. */
export function safeZone(timezone: string | null | undefined): string {
  if (!timezone) return "UTC";
  try {
    new Intl.DateTimeFormat(LOCALE, { timeZone: timezone });
    return timezone;
  } catch {
    return "UTC";
  }
}

function fmt(iso: string, timezone: string, options: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat(LOCALE, { ...options, timeZone: safeZone(timezone) }).format(new Date(iso));
}

function time(iso: string, timezone: string): string {
  return fmt(iso, timezone, { hour: "numeric", minute: "2-digit", hour12: true }).replace(/\s/g, " ").toUpperCase();
}

/** "Sat, 7 Nov" (assembled by hand: ICU versions differ on the comma after the weekday). */
function shortDate(iso: string, timezone: string): string {
  return `${fmt(iso, timezone, { weekday: "short" })}, ${fmt(iso, timezone, { day: "numeric", month: "short" })}`;
}

/** Zone label as people read it on a ticket: "GMT", "BST", "GMT+3". */
export function zoneLabel(iso: string, timezone: string): string {
  const parts = new Intl.DateTimeFormat(LOCALE, { timeZone: safeZone(timezone), timeZoneName: "short" }).formatToParts(
    new Date(iso),
  );
  return parts.find((p) => p.type === "timeZoneName")?.value ?? safeZone(timezone);
}

/** Card line, in the event's own zone: "Sat, 7 Nov · 7:00 PM GMT". */
export function cardDate(iso: string, timezone: string): string {
  return `${shortDate(iso, timezone)} · ${time(iso, timezone)} ${zoneLabel(iso, timezone)}`;
}

/** Page eyebrow: "Saturday, 7 November 2026". */
export function headerDate(iso: string, timezone: string): string {
  return fmt(iso, timezone, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
}

function localDay(iso: string, timezone: string): string {
  return fmt(iso, timezone, { year: "numeric", month: "numeric", day: "numeric" });
}

/**
 * Full range with the zone label, always in the event's own zone:
 * "Sat, 7 Nov, 7:00 PM – 11:30 PM GMT" or "Sat, 7 Nov, 7:00 PM – Sun, 8 Nov, 1:00 AM GMT".
 */
export function dateTimeRange(startIso: string, endIso: string | null, timezone: string): string {
  const label = zoneLabel(startIso, timezone);
  const start = `${shortDate(startIso, timezone)}, ${time(startIso, timezone)}`;
  if (!endIso) return `${start} ${label}`;
  if (localDay(startIso, timezone) === localDay(endIso, timezone)) {
    return `${start} – ${time(endIso, timezone)} ${label}`;
  }
  return `${start} – ${shortDate(endIso, timezone)}, ${time(endIso, timezone)} ${zoneLabel(endIso, timezone)}`;
}

/** "Times shown in Europe/London" style helper for the detail page. */
export function zoneNote(timezone: string): string {
  return `Times are shown in the event's time zone (${safeZone(timezone).replace(/_/g, " ")}).`;
}

/**
 * ISO-8601 local time with the zone's UTC offset at that instant ("2026-11-07T19:00:00+00:00"),
 * as schema.org Event dates should carry it.
 */
export function isoWithOffset(iso: string, timezone: string): string {
  const date = new Date(iso);
  const zone = safeZone(timezone);
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    timeZoneName: "longOffset",
  }).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "00";
  const raw = get("timeZoneName"); // "GMT", "GMT+03:00", "GMT-05:00"
  const offset = raw === "GMT" || raw === "UTC" ? "+00:00" : raw.replace("GMT", "").replace("−", "-");
  return `${get("year")}-${get("month")}-${get("day")}T${get("hour")}:${get("minute")}:${get("second")}${offset}`;
}

function money(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat(LOCALE, { style: "currency", currency }).format(amount).replace(/\s/g, " ");
  } catch {
    return `${amount.toLocaleString(LOCALE, { maximumFractionDigits: 2 })} ${currency}`;
  }
}

/** "Tickets £15.00", "Tickets from £15.00", "Free tickets", or null when the event is not ticketed. */
export function ticketLabel(tickets: PublicEventTickets | null): string | null {
  if (!tickets) return null;
  if (tickets.highestPrice === 0) return "Free tickets";
  if (tickets.lowestPrice === 0) return "Free and paid tickets";
  const low = money(tickets.lowestPrice, tickets.currency);
  return tickets.lowestPrice === tickets.highestPrice ? `Tickets ${low}` : `Tickets from ${low}`;
}

/** "Meskel Hall, Germany" / "Online event". */
export function whereLabel(event: Pick<PublicEvent, "eventMode" | "venueName" | "countryName">): string {
  if (event.eventMode === "ONLINE_EXTERNAL") return "Online event";
  const parts = [event.venueName, event.countryName].filter((p): p is string => !!p);
  const unique = parts.filter((p, i) => parts.findIndex((q) => q.toLowerCase() === p.toLowerCase()) === i);
  return unique.length > 0 ? unique.join(", ") : "In person";
}

export function attendeesLabel(count: number | null): string | null {
  if (count === null || count <= 0) return null;
  if (count >= 1000) return `${(count / 1000).toFixed(1)}k going`;
  return `${count} going`;
}

/** Plain-text excerpt for meta descriptions: collapses whitespace, cuts at a word boundary. */
export function excerpt(text: string, max = 160): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max - 1);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).replace(/[\s.,;:!?-]+$/, "")}…`;
}
