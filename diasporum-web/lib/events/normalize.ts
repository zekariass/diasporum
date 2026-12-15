import type { EventMode, PublicEvent, PublicEventsPage, PublicEventTickets } from "./types.ts";

/**
 * Turns the public events API payload (docs/events/public-api.md in the backend) into the web's
 * own shape. Strict about what makes an event usable (id, title, a valid start instant) and
 * forgiving about the rest: a malformed item is dropped, never rendered half-filled, and extra
 * fields the backend adds later are ignored.
 */

type Obj = Record<string, unknown>;

function isObj(v: unknown): v is Obj {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function str(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t ? t : null;
}

function num(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) return Number(v);
  return null;
}

function instant(v: unknown): string | null {
  const s = str(v);
  if (!s) return null;
  return Number.isNaN(new Date(s).getTime()) ? null : s;
}

/**
 * Cover URL for the browser. The API sends a path relative to its own origin
 * ("/api/v1/public/events/{id}/cover"); `assetOrigin` is that origin as the public internet
 * reaches it. Absolute https URLs pass through; anything else (javascript:, data:, http to a
 * foreign host, a relative path with no known origin) is dropped.
 */
export function resolveCoverUrl(v: unknown, assetOrigin: string | null): string | null {
  const s = str(v);
  if (!s) return null;
  if (s.startsWith("/") && !s.startsWith("//")) {
    if (!assetOrigin) return null;
    try {
      const origin = new URL(assetOrigin);
      if (origin.protocol !== "https:" && origin.protocol !== "http:") return null;
      return new URL(s, origin.origin).toString();
    } catch {
      return null;
    }
  }
  try {
    const u = new URL(s);
    return u.protocol === "https:" ? u.toString() : null;
  } catch {
    return null;
  }
}

function tickets(raw: Obj): PublicEventTickets | null {
  const t = isObj(raw.tickets) ? raw.tickets : null;
  if (raw.ticketed !== true || !t) return null;
  const lowest = num(t.lowestPrice);
  const highest = num(t.highestPrice) ?? lowest;
  const currency = str(t.currency)?.toUpperCase() ?? null;
  if (lowest === null || highest === null || lowest < 0 || highest < lowest || !currency || !/^[A-Z]{3}$/.test(currency)) {
    return null;
  }
  return { lowestPrice: lowest, highestPrice: highest, currency };
}

/** One `PublicEventCard` (list) or detail object. */
export function normalizeEvent(raw: unknown, assetOrigin: string | null = null): PublicEvent | null {
  if (!isObj(raw)) return null;
  const id = str(raw.id);
  const title = str(raw.title);
  const startsAt = instant(raw.startsAt);
  if (!id || !title || !startsAt) return null;

  const category = isObj(raw.category) ? raw.category : null;
  const country = isObj(raw.country) ? raw.country : null;
  const iso2 = str(country?.iso2)?.toUpperCase() ?? null;
  const attending = num(raw.attendeeCount);

  return {
    id,
    title,
    description: str(raw.description) ?? str(raw.summary) ?? "",
    eventMode: (str(raw.eventMode) === "ONLINE_EXTERNAL" ? "ONLINE_EXTERNAL" : "IN_PERSON") satisfies EventMode,
    startsAt,
    endsAt: instant(raw.endsAt),
    timezone: str(raw.timezone) ?? "UTC",
    venueName: str(raw.venueName),
    countryCode: iso2 && /^[A-Z]{2}$/.test(iso2) ? iso2 : null,
    countryName: str(country?.name),
    coverUrl: resolveCoverUrl(raw.coverImageUrl, assetOrigin),
    categoryKey: str(category?.key)?.toUpperCase() ?? null,
    categoryName: str(category?.name),
    organizerName: str(raw.organizerName),
    organizerIsBusiness: raw.organizerIsBusiness === true,
    attending: attending !== null && attending >= 0 ? Math.floor(attending) : null,
    updatedAt: instant(raw.updatedAt),
    tickets: tickets(raw),
  };
}

/** `{ items: [...], nextCursor }`. */
export function normalizePage(raw: unknown, assetOrigin: string | null = null): PublicEventsPage {
  const o = isObj(raw) ? raw : null;
  const list = o && Array.isArray(o.items) ? o.items : [];
  return {
    items: list.map((item) => normalizeEvent(item, assetOrigin)).filter((e): e is PublicEvent => e !== null),
    nextCursor: str(o?.nextCursor),
  };
}
