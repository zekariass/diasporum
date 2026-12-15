/**
 * One paged list for the events screens (Discover, Saved, My events).
 *
 * What it guarantees that a hand-rolled `loading` flag does not:
 *  - a response for superseded inputs (another filter, tab or refresh started
 *    after the request) is dropped, so stale rows never replace fresh ones and
 *    a filter change is never swallowed by a request that was already running;
 *  - "load more" is one-at-a-time, de-duplicates rows by id, and stops on an
 *    empty page or a repeated cursor (no end-of-list request loops);
 *  - a failed "load more" is reported (`moreError`) and can be retried instead
 *    of silently stalling;
 *  - coming back to the screen (e.g. after saving or RSVPing on the detail
 *    screen) quietly re-fetches the pages already loaded, so hearts, RSVP pills
 *    and counts are not stale.
 * `fetchPage` must change identity exactly when the inputs change (wrap it in
 * useCallback over the filters); the list then resets and shows its skeleton.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { useFocusEffect } from "expo-router";

import { ApiError } from "@/core/api/api-error";

export interface PageResult<T> {
  items: T[];
  /** Cursor for the next page, or null when this was the last one. */
  next: string | null;
}

export type FetchPage<T> = (cursor: string | null) => Promise<PageResult<T>>;

/** Most pages a quiet re-fetch will walk (keeps a long scroll from costing a burst of requests). */
const MAX_REVALIDATE_PAGES = 5;

type Mode = "load" | "refresh" | "silent";

function dedupe<T>(rows: readonly T[], getId: (row: T) => string): T[] {
  const seen = new Set<string>();
  return rows.filter((row) => {
    const id = getId(row);
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

export function usePagedList<T>({
  fetchPage,
  getId,
  failureMessage,
  revalidateOnFocus = true,
  enabled = true,
}: {
  fetchPage: FetchPage<T>;
  getId: (row: T) => string;
  failureMessage: string;
  revalidateOnFocus?: boolean;
  /** False holds the list on its skeleton until the inputs are known (e.g. a remembered filter is still being read). */
  enabled?: boolean;
}) {
  const [items, setItems] = useState<T[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [moreError, setMoreError] = useState(false);

  const fetchRef = useRef(fetchPage);
  const enabledRef = useRef(enabled);
  const focusRef = useRef(revalidateOnFocus);
  const getIdRef = useRef(getId);
  const messageRef = useRef(failureMessage);
  /** Newest request generation; anything older is ignored when it lands. */
  const generation = useRef(0);
  const paging = useRef(false);
  const busy = useRef(false);
  const pagesLoaded = useRef(0);

  useEffect(() => {
    fetchRef.current = fetchPage;
    getIdRef.current = getId;
    messageRef.current = failureMessage;
    enabledRef.current = enabled;
    focusRef.current = revalidateOnFocus;
  });

  // New inputs: back to the skeleton with an empty list, adjusted during
  // render rather than in an effect (react-hooks/set-state-in-effect).
  const [prevFetch, setPrevFetch] = useState(() => fetchPage);
  if (prevFetch !== fetchPage) {
    // Wrapped: a function passed straight to a state setter would be called as an updater.
    setPrevFetch(() => fetchPage);
    setItems([]);
    setNext(null);
    setLoading(true);
    setRefreshing(false);
    setLoadingMore(false);
    setError(null);
    setMoreError(false);
  }

  const reload = useCallback(async (mode: Mode) => {
    const id = ++generation.current;
    paging.current = false;
    busy.current = mode !== "silent";
    // State is only touched after this tick, so effects calling reload never set state synchronously.
    await Promise.resolve();
    if (id !== generation.current) return;
    if (mode === "load") {
      setLoading(true);
      setError(null);
    }
    setLoadingMore(false);
    setMoreError(false);
    try {
      const wanted = mode === "silent" ? Math.min(Math.max(pagesLoaded.current, 1), MAX_REVALIDATE_PAGES) : 1;
      let cursor: string | null = null;
      let rows: T[] = [];
      let pages = 0;
      for (let i = 0; i < wanted; i++) {
        const page: PageResult<T> = await fetchRef.current(cursor);
        if (id !== generation.current) return;
        rows = rows.concat(page.items);
        pages += 1;
        // An empty page or a repeated cursor ends the walk instead of looping.
        const following: string | null = page.items.length > 0 && page.next !== cursor ? page.next : null;
        cursor = following;
        if (!cursor) break;
      }
      pagesLoaded.current = pages;
      setItems(dedupe(rows, getIdRef.current));
      setNext(cursor);
      setError(null);
    } catch (cause) {
      if (id !== generation.current) return;
      // A quiet re-fetch that fails leaves what is on screen alone.
      if (mode !== "silent") {
        setError(ApiError.isApiError(cause) ? cause.userMessage : messageRef.current);
      }
    } finally {
      if (id === generation.current) {
        busy.current = false;
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  // First page for these inputs. Superseded/unmounted requests are dropped via the generation.
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    // Started from a microtask so the effect itself never sets state synchronously.
    queueMicrotask(() => {
      if (live) void reload("load");
    });
    return () => {
      live = false;
      generation.current += 1;
    };
  }, [fetchPage, reload, enabled]);

  const refresh = useCallback(() => {
    setRefreshing(true);
    void reload("refresh");
  }, [reload]);

  /** Retry after a failed first page (shows the skeleton again). */
  const retry = useCallback(() => {
    void reload("load");
  }, [reload]);

  const loadMore = useCallback(async () => {
    if (!next || paging.current || busy.current) return;
    const id = generation.current;
    const cursor = next;
    paging.current = true;
    setLoadingMore(true);
    setMoreError(false);
    try {
      const page = await fetchRef.current(cursor);
      if (id !== generation.current) return;
      pagesLoaded.current += 1;
      setItems((current) => dedupe([...current, ...page.items], getIdRef.current));
      setNext(page.items.length === 0 || page.next === cursor ? null : page.next);
    } catch {
      if (id === generation.current) setMoreError(true);
    } finally {
      if (id === generation.current) {
        paging.current = false;
        setLoadingMore(false);
      }
    }
  }, [next]);

  const focused = useRef(false);
  useFocusEffect(
    useCallback(() => {
      // Stable on purpose: a changing callback would re-run on every filter change, not only on coming back.
      if (focused.current && enabledRef.current && focusRef.current && !busy.current && !paging.current) {
        void reload("silent");
      }
      focused.current = true;
    }, [reload]),
  );

  /** Patch one row in place (optimistic save/RSVP). */
  const updateItem = useCallback((id: string, patch: (row: T) => T) => {
    setItems((current) => current.map((row) => (getIdRef.current(row) === id ? patch(row) : row)));
  }, []);

  /** Drop one row (e.g. an event that was just un-saved from Saved). */
  const removeItem = useCallback((id: string) => {
    setItems((current) => current.filter((row) => getIdRef.current(row) !== id));
  }, []);

  return {
    items,
    setItems,
    updateItem,
    removeItem,
    hasMore: next !== null,
    loading,
    refreshing,
    loadingMore,
    error,
    moreError,
    refresh,
    retry,
    loadMore,
  };
}
