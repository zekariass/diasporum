/**
 * Discovery filters for /events. Everything lives in the URL so a filtered list is shareable and
 * server-rendered: `q`, `category`, `country`, `from`, `to`, plus `cursor` (the API pages by cursor).
 * Raw input is untrusted: every value is validated here before it reaches the API or the markup.
 */

export interface DiscoveryParams {
  q: string | null;
  /** Category key, upper case ("CULTURAL"). */
  category: string | null;
  /** ISO 3166-1 alpha-2, upper case. */
  country: string | null;
  /** Inclusive calendar dates, "YYYY-MM-DD". */
  from: string | null;
  to: string | null;
  /** Continuation token from the previous page's `nextCursor`. */
  cursor: string | null;
}

export type SearchParamsInput = Record<string, string | string[] | undefined>;

/** The API allows up to 50; 12 fills a 3-column grid evenly. */
export const PAGE_SIZE = 12;

/** Global event categories seeded by the backend (country-specific ones appear by their own name). */
export const EVENT_CATEGORIES: { key: string; label: string }[] = [
  { key: "CULTURAL", label: "Cultural event" },
  { key: "SOCIAL_GATHERING", label: "Social gathering" },
  { key: "NETWORKING", label: "Networking" },
  { key: "WORKSHOP", label: "Workshop" },
  { key: "EDUCATION", label: "Education" },
  { key: "FAMILY", label: "Family" },
  { key: "SPORTS", label: "Sports" },
  { key: "OTHER", label: "Other" },
];

export function categoryLabel(key: string): string {
  const known = EVENT_CATEGORIES.find((c) => c.key === key.toUpperCase());
  if (known) return known.label;
  const words = key.replace(/[_-]+/g, " ").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function first(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}

/** "YYYY-MM-DD" that is a real calendar date, else null. */
export function parseDay(v: string | undefined): string | null {
  if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(v) ? v : null;
}

export function parseDiscoveryParams(sp: SearchParamsInput): DiscoveryParams {
  const q = first(sp.q)?.replace(/\s+/g, " ").trim().slice(0, 100) || null;
  const rawCategory = first(sp.category)?.trim();
  const category = rawCategory && /^[A-Za-z0-9_-]{1,50}$/.test(rawCategory) ? rawCategory.toUpperCase() : null;
  const rawCountry = first(sp.country)?.trim();
  const country = rawCountry && /^[A-Za-z]{2}$/.test(rawCountry) ? rawCountry.toUpperCase() : null;

  let from = parseDay(first(sp.from)?.trim());
  let to = parseDay(first(sp.to)?.trim());
  if (from && to && from > to) [from, to] = [to, from];

  const rawCursor = first(sp.cursor)?.trim();
  const cursor = rawCursor && rawCursor.length <= 300 && /^[A-Za-z0-9_\-=.:+/~]+$/.test(rawCursor) ? rawCursor : null;

  return { q, category, country, from, to, cursor };
}

export function hasActiveFilters(p: DiscoveryParams): boolean {
  return !!(p.q || p.category || p.country || p.from || p.to);
}

/** True for any URL that is not the plain first page of the unfiltered list. */
export function isRefinedView(p: DiscoveryParams): boolean {
  return hasActiveFilters(p) || !!p.cursor;
}

type Overrides = Partial<Pick<DiscoveryParams, "q" | "category" | "country" | "from" | "to" | "cursor">>;

/**
 * Shareable `/events` URL for `base` with `overrides` applied. Changing a filter starts again
 * from the first page; overriding only `cursor` keeps the filters and moves along.
 */
export function eventsHref(base: DiscoveryParams, overrides: Overrides = {}): string {
  const keys = Object.keys(overrides);
  const merged = { ...base, ...overrides };
  if (keys.some((k) => k !== "cursor")) merged.cursor = "cursor" in overrides ? overrides.cursor ?? null : null;
  const sp = new URLSearchParams();
  if (merged.q) sp.set("q", merged.q);
  if (merged.category) sp.set("category", merged.category);
  if (merged.country) sp.set("country", merged.country);
  if (merged.from) sp.set("from", merged.from);
  if (merged.to) sp.set("to", merged.to);
  if (merged.cursor) sp.set("cursor", merged.cursor);
  const s = sp.toString();
  return `/events${s ? `?${s}` : ""}`;
}

/**
 * Query string values for `GET /api/v1/public/events`. Without `from` the API returns upcoming and
 * still-running events, which is what the list should show.
 */
export function toApiQuery(p: DiscoveryParams, size = PAGE_SIZE): Record<string, string> {
  const query: Record<string, string> = { size: String(size) };
  if (p.q) query.search = p.q;
  if (p.category) query.category = p.category;
  if (p.country) query.country = p.country;
  if (p.from) query.from = `${p.from}T00:00:00Z`;
  if (p.to) query.to = `${p.to}T23:59:59Z`;
  if (p.cursor) query.cursor = p.cursor;
  return query;
}

/* ------------------------------------------------------------------ Countries */

const NOT_A_COUNTRY = new Set(["AC", "CP", "DG", "EA", "EU", "EZ", "IC", "QO", "TA", "UN", "XA", "XB", "ZZ"]);

let countryCache: { code: string; name: string }[] | null = null;

/** Every ISO 3166-1 country, named in English and sorted by name. */
export function countryOptions(): { code: string; name: string }[] {
  if (countryCache) return countryCache;
  const names = new Intl.DisplayNames(["en"], { type: "region" });
  const out: { code: string; name: string }[] = [];
  for (let a = 65; a <= 90; a++) {
    for (let b = 65; b <= 90; b++) {
      const code = String.fromCharCode(a, b);
      if (NOT_A_COUNTRY.has(code)) continue;
      let name: string | undefined;
      try {
        name = names.of(code);
      } catch {
        continue;
      }
      if (name && name !== code && name !== "Unknown Region") out.push({ code, name });
    }
  }
  countryCache = out.sort((x, y) => x.name.localeCompare(y.name, "en"));
  return countryCache;
}

export function countryName(code: string): string {
  return countryOptions().find((c) => c.code === code.toUpperCase())?.name ?? code.toUpperCase();
}
