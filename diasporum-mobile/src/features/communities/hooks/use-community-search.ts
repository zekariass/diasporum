/**
 * Catalogue community search — debounced, paged queries against
 * `GET /api/v1/taxonomy/communities` (the only community-search endpoint).
 *
 * The backend paginates by `page`/`size` (not cursor), so the hook tracks a
 * page index and `total` for load-more. A request sequence guard drops stale
 * responses when the query changes mid-flight; selections live in the caller
 * so paging/searching never drops them.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useSession } from "@/core/session/session-provider";
import { createTaxonomyApi } from "@/features/onboarding/services/taxonomy-api";
import { ApiError } from "@/core/api/api-error";
import type { CommunityRef } from "../types/community-targeting.types";
import { communityRefFromView } from "../utils/community-targeting.utils";

export interface CommunitySearchOptions {
  /** Restrict the catalogue to one origin country (server-side filter). */
  originCountryId?: string;
  /** Defaults to active communities only. */
  active?: boolean;
  /** Page size for search + load-more requests (default 25). */
  pageSize?: number;
  /** Set false to suspend fetching (e.g. while a sheet is closed). */
  enabled?: boolean;
  /** Debounce delay in ms (default 350). */
  debounceMs?: number;
}

export interface CommunitySearchResult {
  /** Accumulated items across loaded pages (deduplicated by id). */
  items: CommunityRef[];
  /** Debounced query actually driving the current result set. */
  query: string;
  loading: boolean;
  loadingMore: boolean;
  hasMore: boolean;
  error: string | null;
  retry: () => void;
  loadMore: () => void;
}

export function useCommunitySearch(
  search: string,
  options: CommunitySearchOptions = {},
): CommunitySearchResult {
  const {
    originCountryId,
    active = true,
    pageSize = 25,
    enabled = true,
    debounceMs = 350,
  } = options;
  const { apiClient } = useSession();
  const api = useMemo(() => createTaxonomyApi(apiClient), [apiClient]);

  const [debounced, setDebounced] = useState("");
  const [items, setItems] = useState<CommunityRef[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Monotonic request id — a slow earlier response must not overwrite a
   *  newer query's results. */
  const requestSeq = useRef(0);

  // Debounce the raw input — same 400ms-ish pattern the other screens use.
  useEffect(() => {
    const t = setTimeout(() => setDebounced(search.trim()), debounceMs);
    return () => clearTimeout(t);
  }, [search, debounceMs]);

  const fetchPage = useCallback(
    (query: string, page: number) => {
      const seq = ++requestSeq.current;
      const isFirstPage = page === 0;
      return Promise.resolve()
        .then(() => {
          if (isFirstPage) setLoading(true);
          else setLoadingMore(true);
        })
        .then(() =>
          api.communities({
            search: query || undefined,
            active,
            originCountryId,
            page,
            size: pageSize,
          }),
        )
        .then((res) => {
          if (requestSeq.current !== seq) return;
          const mapped = res.items.map(communityRefFromView);
          setItems((prev) => {
            if (isFirstPage) return mapped;
            const seen = new Set(prev.map((c) => c.id));
            return [...prev, ...mapped.filter((c) => !seen.has(c.id))];
          });
          setTotal(res.total);
          setError(null);
        })
        .catch((e: unknown) => {
          if (requestSeq.current !== seq) return;
          setError(
            ApiError.isApiError(e)
              ? e.userMessage
              : "Could not load communities.",
          );
        })
        .finally(() => {
          if (requestSeq.current !== seq) return;
          setLoading(false);
          setLoadingMore(false);
        });
    },
    [api, active, originCountryId, pageSize],
  );

  // First page whenever the effective query/filters change.
  useEffect(() => {
    if (!enabled) return;
    void fetchPage(debounced, 0);
  }, [enabled, debounced, fetchPage]);

  const retry = useCallback(() => {
    void fetchPage(debounced, 0);
  }, [fetchPage, debounced]);

  const hasMore = items.length < total;
  const loadMore = useCallback(() => {
    if (!hasMore || loadingMore || loading) return;
    void fetchPage(debounced, Math.floor(items.length / pageSize));
  }, [hasMore, loadingMore, loading, fetchPage, debounced, items, pageSize]);

  return {
    items,
    query: debounced,
    loading,
    loadingMore,
    hasMore,
    error,
    retry,
    loadMore,
  };
}
