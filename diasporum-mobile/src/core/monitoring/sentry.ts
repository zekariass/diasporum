/**
 * Crash and error reporting (Sentry). Off unless EXPO_PUBLIC_SENTRY_DSN is
 * set. Reports carry the environment and, once signed in, the user's id only:
 * no names, emails or other personal data (sendDefaultPii stays false).
 */
import * as Sentry from "@sentry/react-native";

import { appConfig } from "@/core/config/env";

let started = false;

export function initSentry(dsn = appConfig.sentryDsn): boolean {
  if (started || !dsn) return started;
  Sentry.init({
    dsn,
    environment: appConfig.appEnv,
    sendDefaultPii: false,
    // A sample of sessions for performance traces; every crash and error is sent.
    tracesSampleRate: appConfig.appEnv === "production" ? 0.1 : 1.0,
    enableNative: true,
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
