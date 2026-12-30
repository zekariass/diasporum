import { APP_SCHEME, isEventId } from "../events/seo.ts";

/**
 * Share links. The mobile app shares `${SITE_URL}/p/{postId}`, `/events/{eventId}` and `/invite`;
 * with app links verified (see verification.ts) the OS opens those in the app directly, and these
 * pages are the fallback for everyone else. Their "Open in the app" buttons use the custom scheme.
 */

/** Post ids are UUIDs, like event ids; anything else is a 404. */
export const isPostId = isEventId;

export function postPath(id: string): string {
  return `/p/${id}`;
}

/** Opens the post inside the installed app (it checks community membership itself). */
export function postAppLink(id: string): string {
  return `${APP_SCHEME}://posts/${encodeURIComponent(id)}`;
}

/** Opens the app at its home screen. */
export const APP_HOME_LINK = `${APP_SCHEME}://`;

/**
 * `/invite?c={communityId}` opens that community in the app; anything else (missing, repeated or
 * not a UUID) opens the app home. Only a validated UUID ever reaches the link, and the page never
 * renders query text, so an invite URL cannot be dressed up with someone else's words.
 */
export function inviteAppLink(communityId: string | string[] | undefined): string {
  return typeof communityId === "string" && isEventId(communityId)
    ? `${APP_SCHEME}://community/${encodeURIComponent(communityId)}`
    : APP_HOME_LINK;
}
