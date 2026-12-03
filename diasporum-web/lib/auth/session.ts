import "server-only";
import { cookies } from "next/headers";
import {
  ACCESS_COOKIE,
  REFRESH_COOKIE,
  REFRESH_COOKIE_MAX_AGE,
  accessCookieMaxAge,
  sessionCookieOptions,
} from "./cookies";
import type { AuthTokens } from "./types";

/** The current access token, or null. Readable in any server context. */
export async function getAccessToken(): Promise<string | null> {
  return (await cookies()).get(ACCESS_COOKIE)?.value ?? null;
}

/** Whether the request carries any session (access or refresh token). */
export async function hasSession(): Promise<boolean> {
  const store = await cookies();
  return store.has(ACCESS_COOKIE) || store.has(REFRESH_COOKIE);
}

/** Persists a freshly issued token pair. Server Actions / Route Handlers only. */
export async function setSession(tokens: AuthTokens): Promise<void> {
  const store = await cookies();
  store.set(ACCESS_COOKIE, tokens.accessToken, sessionCookieOptions(accessCookieMaxAge(tokens.expiresIn)));
  store.set(REFRESH_COOKIE, tokens.refreshToken, sessionCookieOptions(REFRESH_COOKIE_MAX_AGE));
}

/** Deletes both session cookies. Server Actions / Route Handlers only. */
export async function clearSession(): Promise<void> {
  const store = await cookies();
  store.set(ACCESS_COOKIE, "", sessionCookieOptions(0));
  store.set(REFRESH_COOKIE, "", sessionCookieOptions(0));
}

/**
 * Clears the session where cookies are writable (Server Actions); a no-op while rendering
 * Server Components, where Next.js forbids cookie writes. A stale cookie left behind by a
 * render is harmless: proxy.ts drops it on the next request once refresh is rejected.
 */
export async function clearSessionIfWritable(): Promise<void> {
  try {
    await clearSession();
  } catch {
    // Read-only cookie store (Server Component render).
  }
}
