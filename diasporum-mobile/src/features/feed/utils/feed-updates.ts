import type { ApiClient } from "@/core/api/api-client";
import type { FeedItem, PostType } from "../types/feed-types";

type Update = (item: FeedItem) => FeedItem;
type Listener = (id: string, update: Update) => void;
// Scoped to the authenticated API client; no user data retained after logout.
const listeners = new WeakMap<ApiClient, Set<Listener>>();
export function subscribeFeedUpdates(client: ApiClient, listener: Listener) {
  let set = listeners.get(client);
  if (!set) {
    set = new Set();
    listeners.set(client, set);
  }
  set.add(listener);
  return () => {
    set.delete(listener);
  };
}
export function publishFeedUpdate(
  client: ApiClient,
  id: string,
  update: Update,
) {
  listeners.get(client)?.forEach((listener) => listener(id, update));
}

type CreatedListener = (postType: PostType) => void;
const createdListeners = new WeakMap<ApiClient, Set<CreatedListener>>();

/** Called once the backend has confirmed a new post, poll or reel by this viewer. */
export function subscribePostCreated(client: ApiClient, listener: CreatedListener) {
  let set = createdListeners.get(client);
  if (!set) {
    set = new Set();
    createdListeners.set(client, set);
  }
  set.add(listener);
  return () => {
    set.delete(listener);
  };
}

export function publishPostCreated(client: ApiClient, postType: PostType) {
  createdListeners.get(client)?.forEach((listener) => listener(postType));
}
