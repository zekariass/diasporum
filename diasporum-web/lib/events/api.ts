import "server-only";
import { cacheLife } from "next/cache";
import { apiBaseUrl } from "@/lib/api/config";
import { normalizeEvent, normalizePage } from "./normalize";
import { toApiQuery, type DiscoveryParams } from "./discovery";
import { isEventId } from "./seo";
import type { Listed, Loaded, PublicEvent, PublicEventsPage } from "./types";

/**
 * Public, unauthenticated read-only events API (`/api/v1/public/events`, see the backend's
 * docs/events/public-api.md). No session, no cookies: responses are cached and shared between
 * visitors (the API allows 300 requests/minute per IP, and the pages are server-rendered from one
 * address). Failures are never cached and never replaced with stand-in data: callers get
 * `unavailable` and show an honest message.
 */

const PUBLIC_API_TIMEOUT_MS = 8_000;

class PublicApiError extends Error {}

/**
 * Origin the visitor's browser can reach the API on, for cover images (the API returns a path
 * like `/api/v1/public/events/{id}/cover`). NEXT_PUBLIC_API_BASE_URL is the public address;
 * API_BASE_URL (which may be an internal hostname) is only the fallback for local development.
 */
function assetOrigin(): string | null {
  for (const raw of [process.env.NEXT_PUBLIC_API_BASE_URL, process.env.API_BASE_URL]) {
    if (!raw?.trim()) continue;
    try {
      return new URL(raw.trim()).origin;
    } catch {
      /* try the next candidate */
    }
  }
  return null;
}

/** JSON body, or `null` for a 404. Everything else that is not a 2xx throws. */
async function publicGet(path: string, query: Record<string, string> = {}): Promise<unknown | null> {
  let url: URL;
  try {
    url = new URL(`${apiBaseUrl()}${path}`);
  } catch {
    throw new PublicApiError("API base URL is not configured");
  }
  for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v);

  let response: Response;
  try {
    response = await fetch(url, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(PUBLIC_API_TIMEOUT_MS),
    });
  } catch {
    throw new PublicApiError("API unreachable");
  }
  if (response.status === 404) return null;
  if (!response.ok) throw new PublicApiError(`API answered ${response.status}`);
  try {
    return await response.json();
  } catch {
    throw new PublicApiError("API answered with invalid JSON");
  }
}

/** Throws on any failure, so a bad response is never stored in the cache. */
async function cachedEvents(query: Record<string, string>): Promise<PublicEventsPage> {
  "use cache";
  cacheLife({ stale: 60, revalidate: 120, expire: 3600 });
  const raw = await publicGet("/public/events", query);
  if (raw === null) throw new PublicApiError("list endpoint not found");
  return normalizePage(raw, assetOrigin());
}

/** `null` = the event does not exist or is not public; failures throw. */
async function cachedEvent(id: string): Promise<PublicEvent | null> {
  "use cache";
  cacheLife({ stale: 60, revalidate: 120, expire: 3600 });
  const raw = await publicGet(`/public/events/${encodeURIComponent(id)}`);
  return raw === null ? null : normalizeEvent(raw, assetOrigin());
}

export async function listPublicEvents(params: DiscoveryParams): Promise<Listed<PublicEventsPage>> {
  try {
    return { status: "ok", data: await cachedEvents(toApiQuery(params)) };
  } catch {
    return { status: "unavailable" };
  }
}

export async function getPublicEvent(id: string): Promise<Loaded<PublicEvent>> {
  if (!isEventId(id)) return { status: "not-found" };
  try {
    const event = await cachedEvent(id);
    return event ? { status: "ok", data: event } : { status: "not-found" };
  } catch {
    return { status: "unavailable" };
  }
}

/** A few more upcoming events in the same category, for the detail page. */
export async function listRelatedEvents(event: PublicEvent, limit = 3): Promise<PublicEvent[]> {
  if (!event.categoryKey) return [];
  const result = await listPublicEvents({ q: null, category: event.categoryKey, country: null, from: null, to: null, cursor: null });
  if (result.status !== "ok") return [];
  return result.data.items.filter((e) => e.id !== event.id).slice(0, limit);
}

const SITEMAP_PAGE_SIZE = 50;
const SITEMAP_MAX_PAGES = 40;

/** Every upcoming public event, for sitemap.xml (bounded: at most 2,000 entries). */
export async function listAllUpcomingEvents(): Promise<PublicEvent[]> {
  const all: PublicEvent[] = [];
  let cursor: string | null = null;
  try {
    for (let page = 0; page < SITEMAP_MAX_PAGES; page++) {
      const query: Record<string, string> = { size: String(SITEMAP_PAGE_SIZE) };
      if (cursor) query.cursor = cursor;
      const result: PublicEventsPage = await cachedEvents(query);
      all.push(...result.items);
      cursor = result.nextCursor;
      if (!cursor) break;
    }
  } catch {
    // Unreachable API: serve what was collected (possibly nothing) rather than failing the sitemap.
  }
  return all;
}
