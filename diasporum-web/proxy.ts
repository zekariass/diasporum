import { NextResponse, type NextRequest } from "next/server";
import {
  ACCESS_COOKIE,
  REFRESH_COOKIE,
  REFRESH_COOKIE_MAX_AGE,
  accessCookieMaxAge,
  sessionCookieOptions,
} from "@/lib/auth/cookies";
import { accessTokenNeedsRefresh, refreshSession } from "@/lib/auth/refresh";
import type { AuthTokens } from "@/lib/auth/types";
import {
  CONSOLE_INTERNAL_PREFIX,
  NOT_FOUND_REWRITE,
  consoleRoute,
  consoleSlug,
  isInternalConsolePath,
} from "@/lib/console/config";

/**
 * Admin-console gate (runs before rendering, so blocked paths get a real 404 status):
 *
 * 1. Direct requests for the internal `/admin-console/...` route → the normal 404 page.
 * 2. `/{ADMIN_CONSOLE_SLUG}/...` → rewritten onto `/admin-console/...`, marked noindex and
 *    no-referrer (signed media URLs must not receive the slug in a Referer header).
 * 3. On console requests only, refreshes an expiring access token once (single-flight, see
 *    lib/auth/refresh.ts) and forwards the new cookies to both the render and the browser.
 *    Signed-out page loads are redirected to the console login.
 *
 * Everything else passes through untouched. This is not the security boundary — the
 * backend authorizes every /api/v1/admin/** call, and console pages re-check access.
 */
export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  if (isInternalConsolePath(pathname)) {
    return NextResponse.rewrite(new URL(NOT_FOUND_REWRITE, request.url));
  }

  const slug = consoleSlug();
  const route = slug ? consoleRoute(pathname, slug) : null;
  if (!slug || route === null) return NextResponse.next();

  const isLogin = route === "/login" || route.startsWith("/login/");
  let access = request.cookies.get(ACCESS_COOKIE)?.value;
  const refresh = request.cookies.get(REFRESH_COOKIE)?.value;
  let issued: AuthTokens | null = null;
  let ended = false;

  if (refresh && accessTokenNeedsRefresh(access)) {
    const outcome = await refreshSession(refresh, request.headers.get("user-agent"));
    if (outcome.kind === "refreshed") {
      issued = outcome.tokens;
      access = issued.accessToken;
      // Visible to this request's render (forwarded below) …
      request.cookies.set(ACCESS_COOKIE, issued.accessToken);
      request.cookies.set(REFRESH_COOKIE, issued.refreshToken);
    } else if (outcome.kind === "rejected") {
      ended = true;
      access = undefined;
      request.cookies.delete(ACCESS_COOKIE);
      request.cookies.delete(REFRESH_COOKIE);
    }
  }

  const isPageLoad = request.method === "GET" || request.method === "HEAD";
  let response: NextResponse;
  if (!access && !isLogin && isPageLoad) {
    const login = new URL(`/${slug}/login`, request.url);
    if (route && route !== "/") login.searchParams.set("next", `${pathname}${search}`);
    if (ended) login.searchParams.set("reason", "expired");
    response = NextResponse.redirect(login);
  } else {
    const target = new URL(`${CONSOLE_INTERNAL_PREFIX}${route}${search}`, request.url);
    response = NextResponse.rewrite(target, { request: { headers: request.headers } });
  }

  // … and persisted in the browser.
  if (issued) {
    response.cookies.set(ACCESS_COOKIE, issued.accessToken, sessionCookieOptions(accessCookieMaxAge(issued.expiresIn)));
    response.cookies.set(REFRESH_COOKIE, issued.refreshToken, sessionCookieOptions(REFRESH_COOKIE_MAX_AGE));
  } else if (ended) {
    response.cookies.set(ACCESS_COOKIE, "", sessionCookieOptions(0));
    response.cookies.set(REFRESH_COOKIE, "", sessionCookieOptions(0));
  }

  response.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive");
  response.headers.set("Referrer-Policy", "no-referrer");
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

export const config = {
  // Static assets, metadata files and app-link verification files (/.well-known/…, which Apple and
  // Google fetch without cookies and must get without a redirect) never need the gate.
  matcher: ["/((?!_next/static|_next/image|favicon.ico|robots.txt|sitemap.xml|\\.well-known/).*)"],
};
