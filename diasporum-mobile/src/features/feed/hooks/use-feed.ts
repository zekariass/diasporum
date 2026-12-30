/**
 * Feed state hook — cursor pagination, mode + category filtering, the
 * Help / Polls post-type filter and community switching. Single source of
 * truth for the community feed.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { createFeedApi } from "../services/feed-api";
import { useViewingAll } from "./use-viewing-all";
import { useSession } from "@/core/session/session-provider";
import type {
  CategoryView,
  FeedItem,
  FeedMode,
  FeedPostFilter,
  ReactionKey,
} from "../types/feed-types";
import { ApiError } from "@/core/api/api-error";
import { subscribeFeedUpdates, subscribePostCreated } from "../utils/feed-updates";

interface FeedState {
  items: FeedItem[];
  cursor: string | null;
  loading: boolean;
  refreshing: boolean;
  loadingMore: boolean;
  error: string | null;
  hasMore: boolean;
  mode: FeedMode;
  categoryId: string | null;
  postType: FeedPostFilter | null;
  categories: CategoryView[];
}

interface FeedQuery {
  mode: FeedMode;
  categoryId: string | null;
  postType: FeedPostFilter | null;
}

const initial: FeedState = {
  items: [],
  cursor: null,
  loading: false,
  refreshing: false,
  loadingMore: false,
  error: null,
  hasMore: true,
  mode: "FOR_YOU",
  categoryId: null,
  postType: null,
  categories: [],
};

export function useFeed() {
  const { apiClient, session } = useSession();
  const feedApi = useMemo(() => createFeedApi(apiClient), [apiClient]);
  const [state, setState] = useState<FeedState>(initial);
  useEffect(
    () =>
      subscribeFeedUpdates(apiClient, (id, update) => {
        setState((s) => ({
          ...s,
          items: s.items.map((i) => (i.sourceId === id ? update(i) : i)),
        }));
      }),
    [apiClient],
  );
  const requestRef = useRef(false);
  const queuedFetch = useRef<(() => void) | null>(null);
  const communityId = session?.activeCommunityId ?? "";
  const meId = session?.me?.id ?? null;
  const viewingAll = useViewingAll();
  /** What the timeline lists; a change of it starts the feed over. */
  const scope = viewingAll ? "*" : communityId;

  /** One page of the feed for a query; shared by loading and peeking. */
  const loadPage = useCallback(
    (query: FeedQuery, cursor: string | null) => {
      const { mode, categoryId, postType } = query;
      // Following spans every community the viewer can read, so it has no
      // community or category filter. The Help / Polls filter always reads
      // the community feed (server-side post-type filter).
      return mode === "FOLLOWING" && !postType
        ? feedApi.followingFeed(cursor ?? undefined)
        : viewingAll && !postType
          ? feedApi.allCommunitiesFeed(
              mode === "FOLLOWING" ? "FOR_YOU" : mode,
              cursor ?? undefined,
            )
          : feedApi.communityFeed(
              communityId,
              mode === "FOLLOWING" ? "FOR_YOU" : mode,
              postType ? undefined : (categoryId ?? undefined),
              cursor ?? undefined,
              20,
              undefined,
              postType ?? undefined,
            );
    },
    [communityId, viewingAll, feedApi],
  );

  const fetch = useCallback(
    async (query: FeedQuery, cursor: string | null, append: boolean) => {
      if (requestRef.current) {
        // A request is in flight — queue non-append calls so refreshes and
        // category/mode switches aren't swallowed (which would leave the
        // refresh spinner running forever or the list stuck empty).
        if (!append) {
          queuedFetch.current = () => {
            setState((s) => ({ ...s, refreshing: true }));
            void fetch(query, cursor, append);
          };
        }
        return;
      }
      requestRef.current = true;
      setState((s) => ({
        ...s,
        loading: !append,
        loadingMore: append,
        error: null,
      }));
      try {
        const page = await loadPage(query, cursor);
        setState((s) => ({
          ...s,
          items: append
            ? [
                ...s.items,
                ...page.items.filter(
                  (i) => !s.items.some((e) => e.sourceId === i.sourceId),
                ),
              ]
            : page.items,
          cursor: page.nextCursor,
          hasMore: page.nextCursor !== null,
          loading: false,
          loadingMore: false,
          refreshing: false,
        }));
      } catch (err) {
        setState((s) => ({
          ...s,
          loading: false,
          loadingMore: false,
          refreshing: false,
          error: ApiError.isApiError(err)
            ? err.userMessage
            : "Failed to load feed.",
        }));
      } finally {
        requestRef.current = false;
        const queued = queuedFetch.current;
        queuedFetch.current = null;
        queued?.();
      }
    },
    [loadPage],
  );

  const loadMore = useCallback(() => {
    if (state.hasMore && !state.loadingMore && !state.loading)
      void fetch(
        { mode: state.mode, categoryId: state.categoryId, postType: state.postType },
        state.cursor,
        true,
      );
  }, [state, fetch]);

  /**
   * Posts published since the newest one on screen, read from the first page
   * without touching what is shown (the "↑ N new posts" pill). Empty when the
   * feed hasn't loaded or the check fails.
   */
  const peekNewer = useCallback(async (): Promise<FeedItem[]> => {
    const newest = state.items.reduce(
      (max, i) => Math.max(max, Date.parse(i.publishedAt) || 0),
      0,
    );
    if (newest === 0) return [];
    try {
      const page = await loadPage(
        { mode: state.mode, categoryId: state.categoryId, postType: state.postType },
        null,
      );
      const known = new Set(state.items.map((i) => i.sourceId));
      // The viewer's own posts are already shown when they post them.
      return page.items.filter(
        (i) =>
          !known.has(i.sourceId) &&
          Date.parse(i.publishedAt) > newest &&
          (meId == null || i.author?.id !== meId),
      );
    } catch {
      return [];
    }
  }, [state.items, state.mode, state.categoryId, state.postType, loadPage, meId]);

  const refresh = useCallback(() => {
    setState((s) => ({ ...s, refreshing: true, cursor: null, hasMore: true }));
    void fetch(
      { mode: state.mode, categoryId: state.categoryId, postType: state.postType },
      null,
      false,
    );
  }, [state.mode, state.categoryId, state.postType, fetch]);

  // The viewer just posted: reload in place (current posts stay on screen until
  // the new page arrives). Reels are not part of this feed.
  useEffect(
    () =>
      subscribePostCreated(apiClient, (created) => {
        if (created === "REEL") return;
        void fetch(
          { mode: state.mode, categoryId: state.categoryId, postType: state.postType },
          null,
          false,
        );
      }),
    [apiClient, fetch, state.mode, state.categoryId, state.postType],
  );

  const setMode = useCallback(
    (mode: FeedMode) => {
      if (mode === state.mode) return;
      setState((s) => ({ ...s, mode, items: [], cursor: null, hasMore: true }));
      void fetch(
        { mode, categoryId: state.categoryId, postType: state.postType },
        null,
        false,
      );
    },
    [state.mode, state.categoryId, state.postType, fetch],
  );

  /** Help / Polls tabs: narrow the feed to one post type (null = everything). */
  const setPostType = useCallback(
    (postType: FeedPostFilter | null) => {
      if (postType === state.postType) return;
      setState((s) => ({
        ...s,
        postType,
        items: [],
        cursor: null,
        hasMore: true,
      }));
      void fetch(
        { mode: state.mode, categoryId: state.categoryId, postType },
        null,
        false,
      );
    },
    [state.mode, state.categoryId, state.postType, fetch],
  );

  const setCategory = useCallback(
    (categoryId: string | null) => {
      setState((s) => ({
        ...s,
        categoryId,
        items: [],
        cursor: null,
        hasMore: true,
      }));
      void fetch(
        { mode: state.mode, categoryId, postType: state.postType },
        null,
        false,
      );
    },
    [state.mode, state.postType, fetch],
  );

  // Load FEED categories for the active community's destination country.
  // communityContext returns name + destinationCountryId in one round-trip so
  // the categories fetch can start immediately without a React-state chain.
  useEffect(() => {
    if (!communityId) return;
    let cancelled = false;
    void feedApi
      .communityContext(communityId)
      .then((ctx) => {
        if (cancelled) return;
        return feedApi.feedCategories(ctx.destinationCountryId);
      })
      .then((res) => {
        if (!cancelled && res) setState((s) => ({ ...s, categories: res.items }));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [communityId, feedApi]);

  // Start over when the community, or the all-communities view, changes
  const prevScope = useRef(scope);
  useEffect(() => {
    if (scope !== prevScope.current) {
      prevScope.current = scope;
      // Categories belong to the community, so they survive a view change.
      setState((s) => ({ ...initial, categories: s.categories }));
      void fetch(
        { mode: "FOR_YOU", categoryId: null, postType: null },
        null,
        false,
      );
    }
  }, [scope, fetch]);

  // Initial load
  useEffect(() => {
    void fetch({ mode: "FOR_YOU", categoryId: null, postType: null }, null, false);
  }, [fetch]);

  // Mutations that update items in-place
  const updateItem = useCallback(
    (postId: string, updates: Partial<FeedItem>) => {
      setState((s) => ({
        ...s,
        items: s.items.map((i) =>
          i.sourceId === postId ? { ...i, ...updates } : i,
        ),
      }));
    },
    [],
  );

  const react = useCallback(
    async (
      postId: string,
      reaction: ReactionKey,
    ) => {
      const item = state.items.find((i) => i.sourceId === postId);
      const togglingOff =
        !!item?.viewerReaction && item.viewerReaction === reaction;
      updateItem(
        postId,
        togglingOff
          ? {
              viewerReaction: null,
              reactionCount: Math.max(0, (item?.reactionCount ?? 1) - 1),
            }
          : {
              viewerReaction: reaction,
              reactionCount:
                (item?.reactionCount ?? 0) + (item?.viewerReaction ? 0 : 1),
            },
      );
      try {
        if (togglingOff) {
          await feedApi.unreact(postId);
        } else {
          await feedApi.react(postId, reaction);
        }
      } catch {
        updateItem(postId, {
          viewerReaction: item?.viewerReaction ?? null,
          reactionCount: item?.reactionCount ?? 0,
        });
      }
    },
    [state.items, feedApi, updateItem],
  );

  const toggleSave = useCallback(
    async (postId: string) => {
      const item = state.items.find((i) => i.sourceId === postId);
      if (!item) return;
      const willSave = !item.saved;
      updateItem(postId, { saved: willSave });
      try {
        if (willSave) await feedApi.save(postId);
        else await feedApi.unsave(postId);
      } catch {
        updateItem(postId, { saved: item.saved });
      }
    },
    [state.items, feedApi, updateItem],
  );

  /** Optimistic removal; restores the post at its position if the delete fails. */
  const deletePost = useCallback(
    async (postId: string): Promise<boolean> => {
      const index = state.items.findIndex((i) => i.sourceId === postId);
      const removed = index >= 0 ? state.items[index] : null;
      setState((s) => ({
        ...s,
        items: s.items.filter((i) => i.sourceId !== postId),
      }));
      try {
        await feedApi.deletePost(postId);
        return true;
      } catch {
        if (removed) {
          setState((s) => {
            if (s.items.some((i) => i.sourceId === postId)) return s;
            const items = [...s.items];
            items.splice(Math.min(index, items.length), 0, removed);
            return { ...s, items };
          });
        }
        return false;
      }
    },
    [feedApi, state.items],
  );

  const updatePost = useCallback(
    (postId: string, updates: Partial<FeedItem>) => {
      updateItem(postId, updates);
    },
    [updateItem],
  );

  return {
    ...state,
    refresh,
    peekNewer,
    loadMore,
    setMode,
    setCategory,
    setPostType,
    react,
    toggleSave,
    deletePost,
    updatePost,
  };
}
