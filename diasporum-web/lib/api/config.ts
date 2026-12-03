/**
 * Backend base URL, e.g. `http://localhost:8080/api/v1`. Server-side only (no NEXT_PUBLIC_
 * prefix) — shared by the server API client and proxy.ts, so this module must not import
 * `server-only` (the proxy bundle is not a React Server environment).
 */
export function apiBaseUrl(): string {
  const raw = process.env.API_BASE_URL?.trim();
  if (!raw) {
    throw new Error("API_BASE_URL is not configured (see diasporum-web/.env.example).");
  }
  return raw.replace(/\/+$/, "");
}

export const API_TIMEOUT_MS = 15_000;
