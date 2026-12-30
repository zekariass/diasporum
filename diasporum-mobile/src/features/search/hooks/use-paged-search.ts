/**
 * One searchable list: the first page for the current text, then more on
 * demand. While new text is loading, the results of the text it extends (or
 * shortens) stay on screen so the list does not flash on every key press.
 */

import { useCallback, useEffect, useState } from "react";

import { ApiError } from "@/core/api/api-error";

export interface SearchPage<T, C> {
  items: T[];
  /** Where the next page starts; null after the last one. */
  next: C | null;
  /** Matches in total, when the server counts them. */
  total?: number;
}

interface Settled<T, C> extends SearchPage<T, C> {
  query: string;
  error: string | null;
}

export interface PagedSearch<T> {
  items: T[];
  total: number | undefined;
  hasMore: boolean;
  /** Nothing to show for the current text yet. */
  pending: boolean;
  error: string | null;
  loadMore: () => void;
  retry: () => void;
  /** Changes items in place, e.g. an optimistic like. */
  update: (change: (item: T) => T) => void;
}

export function usePagedSearch<T, C>(
  /** Empty searches for nothing. */
  query: string,
  /** Must keep its identity between renders. */
  fetchPage: (query: string, from: C | null) => Promise<SearchPage<T, C>>,
  keyOf: (item: T) => string,
): PagedSearch<T> {
  const [settled, setSettled] = useState<Settled<T, C> | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!query) return;
    let stale = false;
    fetchPage(query, null)
      .then((page) => {
        if (!stale) setSettled({ ...page, query, error: null });
      })
      .catch((e: unknown) => {
        if (stale) return;
        const error = ApiError.isApiError(e) ? e.userMessage : "Check your connection and try again.";
        setSettled({ items: [], next: null, query, error });
      });
    return () => {
      stale = true;
    };
  }, [query, fetchPage, attempt]);

  const current = settled?.query === query ? settled : null;
  const related =
    query !== "" &&
    settled !== null &&
    (query.startsWith(settled.query) || (settled.items.length > 0 && settled.query.startsWith(query)));
  const shown = related ? settled : null;

  const loadMore = () => {
    if (!current?.next || loadingMore) return;
    setLoadingMore(true);
    fetchPage(query, current.next)
      .then((page) =>
        setSettled((s) => {
          if (s?.query !== query) return s;
          const seen = new Set(s.items.map(keyOf));
          return { ...s, next: page.next, items: [...s.items, ...page.items.filter((i) => !seen.has(keyOf(i)))] };
        }),
      )
      .catch(() => {}) // scrolling again asks again
      .finally(() => setLoadingMore(false));
  };

  const retry = useCallback(() => {
    setSettled(null);
    setAttempt((n) => n + 1);
  }, []);

  const update = useCallback(
    (change: (item: T) => T) => setSettled((s) => (s ? { ...s, items: s.items.map(change) } : s)),
    [],
  );

  return {
    items: shown?.items ?? [],
    total: shown?.total,
    hasMore: current?.next != null,
    pending: query !== "" && shown === null,
    error: shown?.error ?? null,
    loadMore,
    retry,
    update,
  };
}
