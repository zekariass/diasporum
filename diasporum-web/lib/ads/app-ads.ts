/**
 * `app-ads.txt` for Google AdMob: names the AdMob account allowed to sell ads in the app, so
 * buyers can tell real inventory from spoofed. AdMob looks for it at the root of the developer
 * website listed in the App Store and Play Store, and limits ads until it is there.
 */

/** Google's certification authority id, the same for every AdMob publisher. */
const GOOGLE_TAG_ID = "f08c47fec0942fa0";
const PUBLISHER_ID = /^pub-\d{16}$/;

/** `ADMOB_PUBLISHER_ID` as `pub-` and 16 digits (a bare `ca-app-pub-…` prefix is accepted), or null. */
export function parsePublisherId(raw: string | undefined): string | null {
  const value = raw?.trim().replace(/^ca-app-/, "").toLowerCase();
  return value && PUBLISHER_ID.test(value) ? value : null;
}

/** The file's contents, or null when no valid publisher id is configured. */
export function appAdsTxt(env: Record<string, string | undefined> = process.env): string | null {
  const publisher = parsePublisherId(env.ADMOB_PUBLISHER_ID);
  return publisher ? `google.com, ${publisher}, DIRECT, ${GOOGLE_TAG_ID}\n` : null;
}
