/**
 * Another member's published posts for their profile screen — cursor pages
 * from `/feed/authors/{id}/posts`, optimistic react/save with rollback, and
 * in-place updates published by other screens (feed-updates).
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { ApiError } from "@/core/api/api-error";
import { useSession } from "@/core/session/session-provider";
import { createFeedApi } from "@/features/feed/services/feed-api";
import type { FeedItem, ReactionKey } from "@/features/feed/types/feed-types";
import { subscribeFeedUpdates } from "@/features/feed/utils/feed-updates";

export function useAuthorPosts(authorId: string, enabled: boolean) {
  const { apiClient } = useSession();
  const feedApi = useMemo(() => createFeedApi(apiClient), [apiClient]);
  const [items, setItems] = useState<FeedItem[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);

  useEffect(
    () =>
      subscribeFeedUpdates(apiClient, (id, update) =>
        setItems((s) => s.map((i) => (i.sourceId === id ? update(i) : i))),
      ),
    [apiClient],
  );

  const fetchPage = useCallback(
    async (from: string | null) => {
      if (inFlight.current || !authorId) return;
      inFlight.current = true;
      setLoading(true);
      setError(null);
      try {
        const page = await feedApi.authorPosts(authorId, from ?? undefined);
        const fresh = page.items.filter((i) => i.contentType !== "REEL");
        setItems((s) => {
          const base = from ? s : [];
          const seen = new Set(base.map((i) => i.sourceId));
          return [...base, ...fresh.filter((i) => !seen.has(i.sourceId))];
        });
        setCursor(page.nextCursor);
        setHasMore(page.nextCursor !== null);
      } catch (err) {
        setError(ApiError.isApiError(err) ? err.userMessage : "Couldn't load posts.");
      } finally {
        inFlight.current = false;
        setLoading(false);
      }
    },
    [authorId, feedApi],
  );

  useEffect(() => {
    // Deferred so the first state update never runs synchronously in the effect.
    if (enabled) void Promise.resolve().then(() => fetchPage(null));
  }, [enabled, fetchPage]);

  const loadMore = useCallback(() => {
    if (hasMore && cursor && !inFlight.current) void fetchPage(cursor);
  }, [cursor, fetchPage, hasMore]);

  const patch = useCallback((postId: string, update: Partial<FeedItem>) => {
    setItems((s) => s.map((i) => (i.sourceId === postId ? { ...i, ...update } : i)));
  }, []);

  const react = useCallback(
    async (postId: string, reaction: ReactionKey) => {
      const item = items.find((i) => i.sourceId === postId);
      if (!item) return;
      const off = item.viewerReaction === reaction;
      patch(postId, off
        ? { viewerReaction: null, reactionCount: Math.max(0, item.reactionCount - 1) }
        : { viewerReaction: reaction, reactionCount: item.reactionCount + (item.viewerReaction ? 0 : 1) });
      try {
        if (off) await feedApi.unreact(postId);
        else await feedApi.react(postId, reaction);
      } catch {
        patch(postId, { viewerReaction: item.viewerReaction, reactionCount: item.reactionCount });
      }
    },
    [feedApi, items, patch],
  );

  const toggleSave = useCallback(
    async (postId: string) => {
      const item = items.find((i) => i.sourceId === postId);
      if (!item) return;
      patch(postId, { saved: !item.saved });
      try {
        if (item.saved) await feedApi.unsave(postId);
        else await feedApi.save(postId);
      } catch {
        patch(postId, { saved: item.saved });
      }
    },
    [feedApi, items, patch],
  );

  return {
    items,
    loading,
    error,
    hasMore,
    reload: () => fetchPage(null),
    loadMore,
    react,
    toggleSave,
  };
}
