/**
 * Crash and error reporting (Sentry). Off unless EXPO_PUBLIC_SENTRY_DSN is
 * set. Reports carry the environment and, once signed in, the user's id only:
 * no names, emails or other personal data (sendDefaultPii stays false), and
 * web addresses lose their query string (search text, signed photo links).
 */
import * as Sentry from "@sentry/react-native";

import { appConfig } from "@/core/config/env";

let started = false;

const URL_KEYS = ["url", "http.url", "url.full"];
const QUERY_KEYS = ["http.query", "url.query"];

const withoutQuery = (text: string) => text.replace(/[?#]\S*/g, "");

/** The same data with query strings removed from any web address in it. */
export function withoutQueries<T extends Record<string, unknown>>(data: T): T {
  const out: Record<string, unknown> = { ...data };
  for (const key of QUERY_KEYS) delete out[key];
  for (const key of URL_KEYS) {
    if (typeof out[key] === "string") out[key] = withoutQuery(out[key] as string);
  }
  return out as T;
}

export function initSentry(dsn = appConfig.sentryDsn): boolean {
  if (started || !dsn) return started;
  Sentry.init({
    dsn,
    environment: appConfig.appEnv,
    sendDefaultPii: false,
    // A sample of sessions for performance traces; every crash and error is sent.
    tracesSampleRate: appConfig.appEnv === "production" ? 0.1 : 1.0,
    enableNative: true,
    beforeBreadcrumb: (crumb) =>
      crumb.data ? { ...crumb, data: withoutQueries(crumb.data) } : crumb,
    beforeSendSpan: (span) => ({
      ...span,
      description: span.op?.startsWith("http") && span.description
        ? withoutQuery(span.description)
        : span.description,
      data: withoutQueries(span.data),
    }),
  });
  started = true;
  return started;
}

/** Ties reports to the signed-in account by id, or clears it on sign-out. */
export function setSentryUser(userId: string | null): void {
  if (!started) return;
  Sentry.setUser(userId ? { id: userId } : null);
}

export const wrapRoot = Sentry.wrap;
