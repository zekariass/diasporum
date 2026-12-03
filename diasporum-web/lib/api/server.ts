import "server-only";
import { clearSessionIfWritable, getAccessToken } from "@/lib/auth/session";
import { API_TIMEOUT_MS, apiBaseUrl } from "./config";
import { ApiError, type ApiErrorBody } from "./types";

export interface ApiRequest {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  /** JSON-serialised request body. */
  body?: unknown;
  query?: Record<string, string | number | boolean | undefined | null>;
  /** Attach the session's bearer token (default true). */
  auth?: boolean;
  headers?: Record<string, string>;
}

/**
 * Typed server-side fetch against the Diasporum API.
 *
 * - Resolves `path` against API_BASE_URL (e.g. `/admin/ads/review-queue`).
 * - Attaches `Authorization: Bearer <access token>` from the httpOnly session cookie.
 * - Maps non-2xx responses to {@link ApiError} using the `{status, code, message}` envelope;
 *   bodiless errors (e.g. Spring Security's bare 401) become `HTTP_<status>`.
 * - On 401, clears the session where cookies are writable. Token *refresh* happens once per
 *   request in proxy.ts (see lib/auth/refresh.ts for why it must not happen here).
 */
export async function apiFetch<T>(path: string, request: ApiRequest = {}): Promise<T> {
  const { method = "GET", body, query, auth = true } = request;

  const url = new URL(`${apiBaseUrl()}${path.startsWith("/") ? path : `/${path}`}`);
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) url.searchParams.set(key, String(value));
  }

  const headers = new Headers(request.headers);
  headers.set("Accept", "application/json");
  if (body !== undefined) headers.set("Content-Type", "application/json");
  if (auth) {
    const token = await getAccessToken();
    if (!token) {
      throw new ApiError({ status: 401, code: "UNAUTHENTICATED", message: "Sign in to continue." });
    }
    headers.set("Authorization", `Bearer ${token}`);
  }

  let response: Response;
  try {
    response = await fetch(url, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(API_TIMEOUT_MS),
    });
  } catch {
    throw new ApiError({
      status: 503,
      code: "API_UNREACHABLE",
      message: "The Diasporum API could not be reached. Try again shortly.",
    });
  }

  if (response.ok) {
    if (response.status === 204) return undefined as T;
    const text = await response.text();
    return (text ? JSON.parse(text) : undefined) as T;
  }

  const error = await toApiError(response);
  if (auth && error.status === 401) await clearSessionIfWritable();
  throw error;
}

async function toApiError(response: Response): Promise<ApiError> {
  let parsed: Partial<ApiErrorBody> | null = null;
  try {
    parsed = (await response.json()) as Partial<ApiErrorBody>;
  } catch {
    parsed = null;
  }
  return new ApiError({
    status: response.status,
    code: typeof parsed?.code === "string" && parsed.code ? parsed.code : `HTTP_${response.status}`,
    message:
      typeof parsed?.message === "string" && parsed.message
        ? parsed.message
        : defaultMessage(response.status),
    path: parsed?.path,
    timestamp: parsed?.timestamp,
    fieldErrors: parsed?.fieldErrors,
  });
}

function defaultMessage(status: number): string {
  if (status === 401) return "Your session has expired. Sign in again.";
  if (status === 403) return "You don't have access to this.";
  if (status === 404) return "Not found.";
  if (status >= 500) return "The Diasporum API had a problem. Try again shortly.";
  return "The request could not be processed.";
}
