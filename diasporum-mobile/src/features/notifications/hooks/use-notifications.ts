/**
 * Notification inbox — cursor pages, an All / Unread filter, pull-to-refresh,
 * optimistic read state (rolled back on failure) and a live refresh when a new
 * notification lands. A live refresh merges new rows onto the top of the list
 * instead of replacing it, so a user who has scrolled down keeps their place.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { ApiError } from "@/core/api/api-error";
import { useSession } from "@/core/session/session-provider";
import { useMessagingRealtime } from "@/features/messaging/hooks/use-realtime";
import { createNotificationsApi } from "../services/notifications-api";
import type { NotificationView } from "../types/notification-types";
import { useActivity } from "./use-activity";

export type NotificationFilter = "all" | "unread";

interface State {
  items: NotificationView[];
  cursor: string | null;
  hasMore: boolean;
  loading: boolean;
  refreshing: boolean;
  loadingMore: boolean;
  error: string | null;
}

const initial: State = {
  items: [],
  cursor: null,
  hasMore: true,
  loading: true,
  refreshing: false,
  loadingMore: false,
  error: null,
};

type Mode = "replace" | "merge";

/** Page-0 rows replace the matching loaded rows and any new ones go on top. */
export function mergeFirstPage(
  current: NotificationView[],
  firstPage: NotificationView[],
): NotificationView[] {
  const fresh = new Map(firstPage.map((i) => [i.id, i]));
  const known = new Set(current.map((i) => i.id));
  const added = firstPage.filter((i) => !known.has(i.id));
  return [...added, ...current.map((i) => fresh.get(i.id) ?? i)];
}

export function useNotifications() {
  const { apiClient } = useSession();
  const api = useMemo(() => createNotificationsApi(apiClient), [apiClient]);
  const realtime = useMessagingRealtime();
  const { notificationsUnread, refresh: refreshBadges, setNotificationsUnread } = useActivity();
  const [state, setState] = useState<State>(initial);
  const [filter, setFilterState] = useState<NotificationFilter>("all");
  const generation = useRef(0);
  const inFlight = useRef<number | null>(null);
  const pendingReload = useRef(false);

  const fetchPage = useCallback(
    async (cursor: string | null, mode: Mode = "replace") => {
      const gen = generation.current;
      if (inFlight.current === gen) {
        // A reload requested mid-flight runs right after instead of being lost.
        if (!cursor) pendingReload.current = true;
        return;
      }
      inFlight.current = gen;
      setState((s) => ({ ...s, loadingMore: !!cursor, error: null }));
      try {
        const page = await api.list(cursor, 20, filter === "unread");
        if (gen !== generation.current) return; // filter changed meanwhile
        setState((s) => {
          if (cursor) {
            const seen = new Set(s.items.map((i) => i.id));
            return {
              ...s,
              items: [...s.items, ...page.items.filter((i) => !seen.has(i.id))],
              cursor: page.nextCursor,
              hasMore: page.nextCursor !== null,
              loading: false,
              refreshing: false,
              loadingMore: false,
            };
          }
          if (mode === "merge" && s.items.length > 0) {
            return {
              ...s,
              items: mergeFirstPage(s.items, page.items),
              loading: false,
              refreshing: false,
              loadingMore: false,
            };
          }
          return {
            ...s,
            items: page.items,
            cursor: page.nextCursor,
            hasMore: page.nextCursor !== null,
            loading: false,
            refreshing: false,
            loadingMore: false,
          };
        });
      } catch (err) {
        if (gen !== generation.current) return;
        setState((s) => ({
          ...s,
          loading: false,
          refreshing: false,
          loadingMore: false,
          error: ApiError.isApiError(err) ? err.userMessage : "Couldn't load notifications.",
        }));
      } finally {
        if (inFlight.current === gen) {
          inFlight.current = null;
          if (pendingReload.current) {
            pendingReload.current = false;
            void fetchPage(null, "merge");
          }
        }
      }
    },
    [api, filter],
  );

  const refresh = useCallback(() => {
    setState((s) => ({ ...s, refreshing: true }));
    void fetchPage(null, "replace");
    refreshBadges();
  }, [fetchPage, refreshBadges]);

  const loadMore = useCallback(() => {
    if (state.hasMore && !state.loadingMore && !state.loading && state.cursor && !state.error) {
      void fetchPage(state.cursor);
    }
  }, [fetchPage, state.cursor, state.error, state.hasMore, state.loading, state.loadingMore]);

  const setFilter = useCallback(
    (next: NotificationFilter) => {
      if (next === filter) return;
      generation.current += 1;
      inFlight.current = null;
      pendingReload.current = false;
      setState(initial);
      setFilterState(next);
    },
    [filter],
  );

  const markRead = useCallback(
    async (id: string) => {
      const target = state.items.find((i) => i.id === id);
      if (!target || target.read) return;
      setState((s) => ({
        ...s,
        items: s.items.map((i) => (i.id === id ? { ...i, read: true } : i)),
      }));
      setNotificationsUnread((n) => Math.max(0, n - 1));
      try {
        await api.markRead(id);
      } catch {
        setState((s) => ({
          ...s,
          items: s.items.map((i) => (i.id === id ? { ...i, read: false } : i)),
        }));
        refreshBadges();
      }
    },
    [api, refreshBadges, setNotificationsUnread, state.items],
  );

  const markAllRead = useCallback(async () => {
    const snapshot = state.items;
    const unreadIds = new Set(snapshot.filter((i) => !i.read).map((i) => i.id));
    setState((s) => ({
      ...s,
      // Nothing is unread any more, so the Unread view is simply empty.
      items: filter === "unread" ? [] : s.items.map((i) => ({ ...i, read: true })),
      hasMore: filter === "unread" ? false : s.hasMore,
      cursor: filter === "unread" ? null : s.cursor,
    }));
    setNotificationsUnread(0);
    try {
      await api.markAllRead();
    } catch {
      setState((s) => ({
        ...s,
        items:
          filter === "unread"
            ? snapshot
            : s.items.map((i) => (unreadIds.has(i.id) ? { ...i, read: false } : i)),
      }));
      refreshBadges();
    }
  }, [api, filter, refreshBadges, setNotificationsUnread, state.items]);

  useEffect(() => {
    void fetchPage(null, "replace");
  }, [fetchPage]);

  useEffect(() => {
    const offs = [
      realtime.on("NOTIFICATION_CREATED", () => void fetchPage(null, "merge")),
      realtime.onConnection((connected, recovered) => {
        if (connected && recovered) void fetchPage(null, "merge");
      }),
    ];
    return () => offs.forEach((off) => off());
  }, [realtime, fetchPage]);

  // The badge count is the server's truth (it includes pages not loaded yet);
  // loaded rows cover the moment before the first count arrives.
  const loadedUnread = state.items.filter((i) => !i.read).length;
  const unreadCount = Math.max(notificationsUnread, loadedUnread);
  return {
    ...state,
    filter,
    setFilter,
    unreadCount,
    unread: unreadCount > 0,
    refresh,
    loadMore,
    markRead,
    markAllRead,
  };
}
