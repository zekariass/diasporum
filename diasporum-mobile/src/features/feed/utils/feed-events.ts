/** Where events sit among the posts of the Home timeline. */
import type { FeedItem } from "../types/feed-types";

/** Posts shown before the first event and between two events in For you. */
export const POSTS_BETWEEN_EVENTS = 2;

const isEvent = (item: FeedItem) => item.contentType === "EVENT_REFERENCE";

/**
 * The feed without the events the "Happening now" strip already shows.
 *
 * With `spaced`, each event also waits until enough posts came before it.
 * Events still waiting at the end stay out while more pages are coming (rows
 * already on screen never move) and follow the last post once there are none.
 */
export function arrangeEvents(
  items: FeedItem[],
  {
    shownAbove,
    spaced,
    hasMore,
  }: {
    /** Event ids in the strip; null while it loads, which holds every event back. */
    shownAbove: ReadonlySet<string> | null;
    spaced: boolean;
    hasMore: boolean;
  },
): FeedItem[] {
  const kept = items.filter(
    (i) => !isEvent(i) || (shownAbove != null && !shownAbove.has(i.sourceId)),
  );
  if (!spaced) return kept;
  const out: FeedItem[] = [];
  const waiting: FeedItem[] = [];
  let posts = 0;
  for (const item of kept) {
    if (isEvent(item)) {
      waiting.push(item);
    } else {
      out.push(item);
      posts += 1;
    }
    if (waiting.length > 0 && posts >= POSTS_BETWEEN_EVENTS) {
      out.push(waiting.shift()!);
      posts = 0;
    }
  }
  return hasMore ? out : [...out, ...waiting];
}
