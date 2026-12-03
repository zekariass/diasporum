/**
 * Session cookie contract, shared by server code (lib/auth/session.ts) and proxy.ts.
 * Both tokens live only in httpOnly cookies — never in client JS or NEXT_PUBLIC_* vars.
 */

export const ACCESS_COOKIE = "dsp_access";
export const REFRESH_COOKIE = "dsp_refresh";

/** Matches the backend default DIASPORUM_REFRESH_TOKEN_TTL (P30D); the backend is the authority. */
export const REFRESH_COOKIE_MAX_AGE = 30 * 24 * 60 * 60;

/** Refresh this many seconds before the access token's `exp`, so in-flight calls don't 401. */
export const ACCESS_REFRESH_LEEWAY_SECONDS = 60;

export interface SessionCookieOptions {
  httpOnly: true;
  secure: boolean;
  sameSite: "lax";
  path: "/";
  maxAge: number;
}

/** `AUTH_COOKIE_SECURE=true|false`; defaults to Secure in production builds. */
function secure(): boolean {
  const flag = process.env.AUTH_COOKIE_SECURE?.trim().toLowerCase();
  if (flag === "true") return true;
  if (flag === "false") return false;
  return process.env.NODE_ENV === "production";
}

export function sessionCookieOptions(maxAge: number): SessionCookieOptions {
  return { httpOnly: true, secure: secure(), sameSite: "lax", path: "/", maxAge };
}

/** Access-cookie lifetime: the token's own lifetime, never negative. */
export function accessCookieMaxAge(expiresInSeconds: number): number {
  return Math.max(0, Math.floor(expiresInSeconds));
}
