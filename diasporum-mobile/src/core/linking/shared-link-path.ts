/**
 * Maps the website's share links onto app routes, for links the OS hands to
 * the app (Universal Links / App Links). The web paths differ from the app's:
 *
 *   /p/<postId>          → /posts/<postId>
 *   /events/<eventId>    → /events/<eventId>
 *   /invite?c=<id>       → /community/<id>
 *   /invite              → /
 *
 * Anything else, including the app's own diasporummobile:// links, is left
 * as it is for Expo Router to resolve.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function sharedLinkPath(path: string): string {
  let url: URL;
  try {
    // Relative paths resolve against a web origin, so they're treated as web paths.
    url = new URL(path, "https://share.invalid");
  } catch {
    return path;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return path;

  const segments = url.pathname.split("/").filter(Boolean);
  if (segments.length === 2 && segments[0] === "p" && UUID.test(segments[1])) {
    return `/posts/${segments[1]}`;
  }
  if (segments.length === 2 && segments[0] === "events" && UUID.test(segments[1])) {
    return `/events/${segments[1]}`;
  }
  if (segments.length === 1 && segments[0] === "invite") {
    const community = url.searchParams.get("c");
    return community && UUID.test(community) ? `/community/${community}` : "/";
  }
  return path;
}
