/** Posts of one community for its page, with optimistic like and save. */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ApiError } from "@/core/api/api-error";
import { useSession } from "@/core/session/session-provider";
import { createFeedApi } from "@/features/feed/services/feed-api";
import type { FeedItem, ReactionKey } from "@/features/feed/types/feed-types";

export function useCommunityPosts(communityId: string, enabled: boolean) {
  const { apiClient } = useSession();
  const api = useMemo(() => createFeedApi(apiClient), [apiClient]);
  const [items, setItems] = useState<FeedItem[]>([]);
  const [loading, setLoading] = useState(enabled);
  const [error, setError] = useState<string | null>(null);
  const cursor = useRef<string | null>(null);
  const busy = useRef(false);

  const load = useCallback(
    async (more: boolean) => {
      if (!enabled || busy.current || (more && !cursor.current)) return;
      busy.current = true;
      if (!more) setLoading(true);
      try {
        const page = await api.communityFeed(
          communityId, "FOR_YOU", undefined, undefined, 20, more ? (cursor.current ?? undefined) : undefined,
        );
        cursor.current = page.nextCursor ?? null;
        setItems((prev) => (more ? [...prev, ...page.items] : page.items));
        setError(null);
      } catch (e) {
        setError(ApiError.isApiError(e) ? e.userMessage : "Couldn't load posts.");
      } finally {
        busy.current = false;
        setLoading(false);
      }
    },
    [api, communityId, enabled],
  );

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load(false);
  }, [load]);

  const patch = useCallback((sourceId: string, change: (item: FeedItem) => FeedItem) => {
    setItems((prev) => prev.map((i) => (i.sourceId === sourceId ? change(i) : i)));
  }, []);

  const react = useCallback(
    (item: FeedItem, reaction: ReactionKey) => {
      const liked = !!item.viewerReaction;
      patch(item.sourceId, (i) => ({
        ...i,
        viewerReaction: liked ? null : reaction,
        reactionCount: Math.max(0, i.reactionCount + (liked ? -1 : 1)),
      }));
      void (liked ? api.unreact(item.sourceId) : api.react(item.sourceId, reaction)).catch(() =>
        patch(item.sourceId, () => item),
      );
    },
    [api, patch],
  );

  const toggleSave = useCallback(
    (item: FeedItem) => {
      patch(item.sourceId, (i) => ({ ...i, saved: !item.saved }));
      void (item.saved ? api.unsave(item.sourceId) : api.save(item.sourceId)).catch(() =>
        patch(item.sourceId, () => item),
      );
    },
    [api, patch],
  );

  return { api, items, loading, error, loadMore: () => void load(true), reload: () => load(false), react, toggleSave, patch };
}
