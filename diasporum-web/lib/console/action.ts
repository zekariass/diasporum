import "server-only";
import { redirect } from "next/navigation";
import { isApiError, type ApiError } from "@/lib/api/types";
import { consoleLoginPath } from "./access";
import { describeError, type MessageTable } from "./messages";

export type Guarded<T> = { ok: true; data: T } | { ok: false; error: string; code: string };

/**
 * Runs an admin API call from a Server Action with a section's own error messages: an expired
 * session goes to the console login, an API error becomes a friendly message from `messages`
 * (never the raw body), anything else propagates to error.tsx.
 */
export async function guardedCall<T>(messages: MessageTable, call: () => Promise<T>): Promise<Guarded<T>> {
  let failure: ApiError;
  try {
    return { ok: true, data: await call() };
  } catch (e) {
    if (!isApiError(e)) throw e;
    failure = e;
  }
  if (failure.status === 401) redirect(consoleLoginPath("expired"));
  return { ok: false, error: describeError(messages, failure.code, failure.message), code: failure.code };
}
