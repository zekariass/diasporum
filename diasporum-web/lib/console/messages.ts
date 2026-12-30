/**
 * Friendly messages for backend machine codes (`ResponseStatusException(status, "CODE")`),
 * shared by console sections that keep their own table. Unknown codes fall back to the
 * backend's safe message plus the code, never the raw body.
 * No imports: unit-tested directly by Node's test runner.
 */

export type MessageTable = Readonly<Record<string, string>>;

/** Codes every admin endpoint can return. */
export const COMMON_MESSAGES: MessageTable = {
  PLATFORM_ADMIN_REQUIRED: "Your account no longer has platform-admin access.",
  VALIDATION_FAILED: "Some of the values were not accepted. Check the form and try again.",
  MALFORMED_REQUEST: "The request could not be read. Reload the page and try again.",
  API_UNREACHABLE: "The Diasporum API could not be reached. Try again shortly.",
};

export function describeError(table: MessageTable, code: string, fallbackMessage?: string): string {
  const known = table[code] ?? COMMON_MESSAGES[code];
  if (known) return known;
  return fallbackMessage ? `${fallbackMessage} (${code})` : `The request could not be processed (${code}).`;
}
