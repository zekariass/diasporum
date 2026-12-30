/**
 * The diasporum-web origin share links point at (EXPO_PUBLIC_SITE_URL).
 *
 * Kept apart from env.ts, which validates the required variables when it is
 * first imported, so share links can be built anywhere (and in any test)
 * without the full app config.
 */

/** An http(s) origin without a trailing slash, or "" when unset or invalid. */
export function optionalHttpsOrigin(value: string | undefined): string {
  const raw = (value ?? '').trim();
  if (!raw) return '';
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return '';
    return url.origin;
  } catch {
    return '';
  }
}

/** EXPO_PUBLIC_SITE_URL as an origin, or "" when unset. */
export function siteUrl(): string {
  return optionalHttpsOrigin(process.env.EXPO_PUBLIC_SITE_URL);
}
