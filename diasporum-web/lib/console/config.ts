/**
 * Admin-console location. Shared by proxy.ts and server code, so no `server-only` import.
 *
 * The console's pages live in `app/admin-console/`, but that path is never served directly:
 * proxy.ts rewrites `/{ADMIN_CONSOLE_SLUG}/...` onto it and turns any direct request for
 * `/admin-console/...` into the ordinary 404. The slug is a UX shield (it keeps the console
 * out of sight); authorization is the backend's PLATFORM_ADMIN check on every admin call.
 */

/** Internal route prefix (the app/ folder). Never linked to, never served directly. */
export const CONSOLE_INTERNAL_PREFIX = "/admin-console";

/** A path with no route, rewritten to so blocked requests get the standard 404 page. */
export const NOT_FOUND_REWRITE = "/__not-found";

const SLUG_PATTERN = /^[A-Za-z0-9_-]{16,128}$/;

/**
 * The configured slug, or null when the console is disabled. Fails closed: an unset,
 * short (< 16 chars) or malformed slug disables the console instead of exposing a
 * guessable path.
 */
export function consoleSlug(): string | null {
  const slug = process.env.ADMIN_CONSOLE_SLUG?.trim();
  return slug && SLUG_PATTERN.test(slug) ? slug : null;
}

/** Public URL path for a console route, e.g. consolePath("/ads") → "/{slug}/ads". */
export function consolePath(route = ""): string {
  const slug = consoleSlug();
  if (!slug) throw new Error("Admin console is disabled (ADMIN_CONSOLE_SLUG is unset or invalid).");
  const suffix = route === "/" ? "" : route;
  return `/${slug}${suffix}`;
}

/** The console-relative route for a public path, or null when the path is not the console's. */
export function consoleRoute(pathname: string, slug: string): string | null {
  const base = `/${slug}`;
  if (pathname === base) return "";
  if (pathname.startsWith(`${base}/`)) return pathname.slice(base.length);
  return null;
}

export function isInternalConsolePath(pathname: string): boolean {
  return pathname === CONSOLE_INTERNAL_PREFIX || pathname.startsWith(`${CONSOLE_INTERNAL_PREFIX}/`);
}

/** Only same-console relative paths are accepted as post-login destinations. */
export function safeConsoleRedirect(next: unknown): string | null {
  const slug = consoleSlug();
  if (!slug || typeof next !== "string" || !next.startsWith("/") || next.startsWith("//")) return null;
  const route = consoleRoute(next.split(/[?#]/)[0], slug);
  if (route === null || route.startsWith("/login")) return null;
  return next;
}
