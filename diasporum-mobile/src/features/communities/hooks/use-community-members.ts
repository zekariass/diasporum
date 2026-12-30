/** Members of one community for its page: loaded once `enabled`, then a page at a time. */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ApiError } from "@/core/api/api-error";
import { useSession } from "@/core/session/session-provider";
import type { ProfileSummary } from "@/features/feed/types/feed-types";
import { createPeopleApi } from "@/features/people/services/people-api";

const PAGE_SIZE = 30;

export function useCommunityMembers(communityId: string, enabled: boolean) {
  const { apiClient } = useSession();
  const api = useMemo(() => createPeopleApi(apiClient), [apiClient]);
  const [items, setItems] = useState<ProfileSummary[]>([]);
  const [hasMore, setHasMore] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const nextPage = useRef<number | null>(0);
  const busy = useRef(false);

  const loadMore = useCallback(async () => {
    const page = nextPage.current;
    if (busy.current || page === null) return;
    busy.current = true;
    setError(null);
    try {
      const res = await api.members(communityId, page, PAGE_SIZE);
      // Blocked members are missing from `items` but counted in `total`.
      const more = (page + 1) * PAGE_SIZE < res.total;
      nextPage.current = more ? page + 1 : null;
      setHasMore(more);
      setItems((prev) => {
        const seen = new Set(prev.map((m) => m.id));
        return [...prev, ...res.items.filter((m) => !seen.has(m.id))];
      });
    } catch (e) {
      setError(ApiError.isApiError(e) ? e.userMessage : "Couldn't load members.");
    } finally {
      busy.current = false;
    }
  }, [api, communityId]);

  useEffect(() => {
    // Coming back to the tab keeps what was loaded.
    if (enabled && nextPage.current === 0) void loadMore();
  }, [enabled, loadMore]);

  return { items, error, loading: hasMore && !error, loadMore: () => void loadMore() };
}
