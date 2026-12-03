import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { apiFetch } from "@/lib/api/server";
import { ApiError, isApiError } from "@/lib/api/types";
import { hasSession } from "@/lib/auth/session";
import type { AuthMe } from "@/lib/auth/types";
import { consolePath } from "./config";
import type { AdminAccess, ConsoleAccess } from "./types";

export function consoleLoginPath(reason?: "expired"): string {
  return consolePath(reason ? `/login?reason=${reason}` : "/login");
}

/**
 * Verifies the session's console access via `GET /admin/access` — once per request
 * (React `cache`), however many layouts/pages ask. Redirects to the console login when
 * signed out or when the session is no longer accepted.
 */
export const getConsoleAccess = cache(async (): Promise<ConsoleAccess> => {
  if (!(await hasSession())) redirect(consoleLoginPath());

  let failure: ApiError;
  try {
    return { kind: "admin", admin: await apiFetch<AdminAccess>("/admin/access") };
  } catch (e) {
    if (!isApiError(e)) throw e;
    failure = e;
  }
  if (failure.status === 401) redirect(consoleLoginPath("expired"));
  if (failure.status !== 403) throw failure;

  const me = await apiFetch<AuthMe>("/auth/me").catch(() => null);
  return { kind: "forbidden", email: me?.email ?? null };
});

export type AdminLoad<T> = { ok: true; data: T } | { ok: false; error: ApiError };

/**
 * Runs an admin API call for a page: 401 → console login; any other API error is returned
 * for the page to render (403 → the no-access state). Non-API errors propagate to error.tsx.
 */
export async function adminLoad<T>(load: () => Promise<T>): Promise<AdminLoad<T>> {
  let failure: ApiError;
  try {
    return { ok: true, data: await load() };
  } catch (e) {
    if (!isApiError(e)) throw e;
    failure = e;
  }
  if (failure.status === 401) redirect(consoleLoginPath("expired"));
  return { ok: false, error: failure };
}
