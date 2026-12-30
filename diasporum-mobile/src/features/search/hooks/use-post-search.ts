import { useCallback, useEffect } from "react";

import { useSession } from "@/core/session/session-provider";
import { createFeedApi } from "@/features/feed/services/feed-api";
import type { FeedItem, ReactionKey } from "@/features/feed/types/feed-types";
import { subscribeFeedUpdates } from "@/features/feed/utils/feed-updates";

import { usePagedSearch } from "./use-paged-search";

const idOf = (p: FeedItem) => p.itemId;

/** Posts of one community, with optimistic like and save. */
export function usePostSearch(communityId: string, query: string) {
  const { apiClient } = useSession();
  const fetchPage = useCallback(
    async (q: string, from: string | null) => {
      const res = await createFeedApi(apiClient).searchPosts(communityId, q, from ?? undefined);
      return { items: res.items, next: res.nextCursor };
    },
    [apiClient, communityId],
  );
  const search = usePagedSearch(communityId ? query : "", fetchPage, idOf);
  const { update } = search;

  // Likes, comments and edits made on the post's own screen.
  useEffect(
    () => subscribeFeedUpdates(apiClient, (id, change) => update((p) => (p.sourceId === id ? change(p) : p))),
    [apiClient, update],
  );

  const attempt = async (post: FeedItem, patch: Partial<FeedItem>, request: () => Promise<unknown>) => {
    const apply = (values: Partial<FeedItem>) =>
      update((p) => (p.sourceId === post.sourceId ? { ...p, ...values } : p));
    apply(patch);
    try {
      await request();
    } catch {
      apply({ viewerReaction: post.viewerReaction, reactionCount: post.reactionCount, saved: post.saved });
    }
  };

  const react = (post: FeedItem, reaction: ReactionKey) => {
    const api = createFeedApi(apiClient);
    const off = post.viewerReaction === reaction;
    const change = off ? -1 : post.viewerReaction ? 0 : 1;
    return attempt(
      post,
      { viewerReaction: off ? null : reaction, reactionCount: Math.max(0, post.reactionCount + change) },
      () => (off ? api.unreact(post.sourceId) : api.react(post.sourceId, reaction)),
    );
  };

  const toggleSave = (post: FeedItem) => {
    const api = createFeedApi(apiClient);
    return attempt(post, { saved: !post.saved }, () =>
      post.saved ? api.unsave(post.sourceId) : api.save(post.sourceId),
    );
  };

  return { ...search, react, toggleSave };
}
