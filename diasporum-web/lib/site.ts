/** Public site configuration. Server-side env only — read at build/prerender time. */

export const SITE_NAME = "Diasporum";

export const SITE_DESCRIPTION =
  "Diasporum connects you with your diaspora community — automatically matched by where you're from " +
  "and where you live now. Feed, messaging, marketplace, events, matchmaking, spare-bag travel and business tools in one app.";

export function siteUrl(): URL {
  const raw = process.env.SITE_URL?.trim();
  try {
    return new URL(raw || "http://localhost:3000");
  } catch {
    return new URL("http://localhost:3000");
  }
}

export interface AppStoreLinks {
  ios: string | null;
  android: string | null;
}

/** Store listings; a missing or non-https URL renders a "coming soon" badge instead of a dead link. */
export function appStoreLinks(): AppStoreLinks {
  const valid = (v: string | undefined) => (v && /^https:\/\//.test(v.trim()) ? v.trim() : null);
  return { ios: valid(process.env.APP_STORE_URL), android: valid(process.env.PLAY_STORE_URL) };
}
