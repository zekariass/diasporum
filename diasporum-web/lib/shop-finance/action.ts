import "server-only";
import { redirect } from "next/navigation";
import { isApiError, type ApiError } from "@/lib/api/types";
import { consoleLoginPath } from "@/lib/console/access";
import { shopFinanceError } from "./messages";

export type { FinanceState } from "./state";

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type Guarded<T> = { ok: true; data: T } | { ok: false; error: string };

/**
 * Runs an admin API call from a Server Action: an expired session goes to the console login,
 * an API error becomes a friendly message (never the raw body), anything else propagates.
 */
export async function guarded<T>(
  call: () => Promise<T>,
  describe: (code: string, message?: string) => string = shopFinanceError,
): Promise<Guarded<T>> {
  let failure: ApiError;
  try {
    return { ok: true, data: await call() };
  } catch (e) {
    if (!isApiError(e)) throw e;
    failure = e;
  }
  if (failure.status === 401) redirect(consoleLoginPath("expired"));
  return { ok: false, error: describe(failure.code, failure.message) };
}
