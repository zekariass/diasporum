/**
 * Links the app shares for posts, events and invites.
 *
 * With EXPO_PUBLIC_SITE_URL set they are web links on diasporum-web
 * (`/p/<postId>`, `/events/<eventId>`, `/invite?c=<communityId>`): anyone can
 * tap them in any chat app, the page opens the app when it's installed (or
 * offers the store), and on a phone with the app the OS opens it directly
 * (Universal Links / App Links, see app.config.ts and +native-intent.tsx).
 * Without a site URL they fall back to the app's own diasporummobile:// links.
 */
import { siteUrl as configuredSiteUrl } from "@/core/config/site-url";

const APP_SCHEME = "diasporummobile://";

function siteOrApp(webPath: string, appPath: string, siteUrl = configuredSiteUrl()): string {
  return siteUrl ? `${siteUrl}${webPath}` : `${APP_SCHEME}${appPath}`;
}

export function postShareUrl(postId: string, siteUrl?: string): string {
  const id = encodeURIComponent(postId);
  return siteOrApp(`/p/${id}`, `posts/${id}`, siteUrl);
}

export function eventShareUrl(eventId: string, siteUrl?: string): string {
  const id = encodeURIComponent(eventId);
  return siteOrApp(`/events/${id}`, `events/${id}`, siteUrl);
}

/** An invitation, to one community when given, else to Diasporum. */
export function inviteShareUrl(communityId?: string | null, siteUrl?: string): string {
  if (!communityId) return siteOrApp("/invite", "", siteUrl);
  const id = encodeURIComponent(communityId);
  return siteOrApp(`/invite?c=${id}`, `community/${id}`, siteUrl);
}
