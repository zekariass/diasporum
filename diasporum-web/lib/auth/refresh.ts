import { API_TIMEOUT_MS, apiBaseUrl } from "@/lib/api/config";
import { ACCESS_REFRESH_LEEWAY_SECONDS } from "./cookies";
import type { AuthTokens } from "./types";

/**
 * Token refresh for proxy.ts — the ONLY place the web app rotates refresh tokens.
 *
 * The backend rotates refresh tokens with replay detection: presenting an already-consumed
 * token revokes the whole session family. Browsers fire several requests at once (document,
 * RSC prefetches, server actions), so concurrent requests carrying the same refresh token
 * share one in-flight rotation, and its result is reused for a short window so a burst
 * that arrives after the first rotation finished still gets the new tokens instead of
 * replaying the old one. This single-flight is per process: run one web instance per
 * console deployment, or put sticky sessions in front of several.
 */

export type RefreshOutcome =
  | { kind: "refreshed"; tokens: AuthTokens }
  /** The backend refused the token (expired, revoked, replayed) — the session is over. */
  | { kind: "rejected" }
  /** Network/5xx — keep the cookies and let the request proceed. */
  | { kind: "unavailable" };

const SHARE_WINDOW_MS = 30_000;
const inflight = new Map<string, { startedAt: number; outcome: Promise<RefreshOutcome> }>();

export function refreshSession(refreshToken: string, userAgent: string | null): Promise<RefreshOutcome> {
  const now = Date.now();
  for (const [token, entry] of inflight) {
    if (now - entry.startedAt > SHARE_WINDOW_MS) inflight.delete(token);
  }
  const existing = inflight.get(refreshToken);
  if (existing) return existing.outcome;

  const outcome = rotate(refreshToken, userAgent);
  inflight.set(refreshToken, { startedAt: now, outcome });
  return outcome;
}

async function rotate(refreshToken: string, userAgent: string | null): Promise<RefreshOutcome> {
  try {
    const res = await fetch(`${apiBaseUrl()}/auth/refresh`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        ...(userAgent ? { "User-Agent": userAgent } : {}),
      },
      body: JSON.stringify({ refreshToken }),
      cache: "no-store",
      signal: AbortSignal.timeout(API_TIMEOUT_MS),
    });
    if (res.ok) return { kind: "refreshed", tokens: (await res.json()) as AuthTokens };
    if (res.status === 400 || res.status === 401 || res.status === 403) return { kind: "rejected" };
    return { kind: "unavailable" };
  } catch {
    return { kind: "unavailable" };
  }
}

/**
 * True when the access token is missing, malformed, or expires within the leeway.
 * Reads `exp` without verifying the signature — this only decides *when* to refresh;
 * the backend verifies every token it receives.
 */
export function accessTokenNeedsRefresh(token: string | undefined): boolean {
  if (!token) return true;
  const exp = jwtExpiry(token);
  if (exp === null) return true;
  return exp - Date.now() / 1000 < ACCESS_REFRESH_LEEWAY_SECONDS;
}

function jwtExpiry(token: string): number | null {
  const payload = token.split(".")[1];
  if (!payload) return null;
  try {
    const base64 = payload.replace(/-/g, "+").replace(/_/g, "/");
    const json = JSON.parse(atob(base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), "="))) as {
      exp?: unknown;
    };
    return typeof json.exp === "number" ? json.exp : null;
  } catch {
    return null;
  }
}
