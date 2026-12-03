/**
 * Notification inbox — cursor pages, pull-to-refresh, optimistic read state
 * (rolled back on failure) and a live refresh when a new notification lands.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { ApiError } from "@/core/api/api-error";
import { useSession } from "@/core/session/session-provider";
import { useMessagingRealtime } from "@/features/messaging/hooks/use-realtime";
import { createNotificationsApi } from "../services/notifications-api";
import type { NotificationView } from "../types/notification-types";
import { useActivity } from "./use-activity";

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

export function useNotifications() {
  const { apiClient } = useSession();
  const api = useMemo(() => createNotificationsApi(apiClient), [apiClient]);
  const realtime = useMessagingRealtime();
  const { refresh: refreshBadges, setNotificationsUnread } = useActivity();
  const [state, setState] = useState<State>(initial);
  const inFlight = useRef(false);
  const pendingReload = useRef(false);

  const fetchPage = useCallback(
    async (cursor: string | null) => {
      if (inFlight.current) {
        // A reload requested mid-flight runs right after instead of being lost.
        if (!cursor) pendingReload.current = true;
        return;
      }
      inFlight.current = true;
      setState((s) => ({ ...s, loadingMore: !!cursor, error: null }));
      try {
        const page = await api.list(cursor);
        setState((s) => {
          const base = cursor ? s.items : [];
          const seen = new Set(base.map((i) => i.id));
          return {
            ...s,
            items: [...base, ...page.items.filter((i) => !seen.has(i.id))],
            cursor: page.nextCursor,
            hasMore: page.nextCursor !== null,
            loading: false,
            refreshing: false,
            loadingMore: false,
          };
        });
      } catch (err) {
        setState((s) => ({
          ...s,
          loading: false,
          refreshing: false,
          loadingMore: false,
          error: ApiError.isApiError(err) ? err.userMessage : "Couldn't load notifications.",
        }));
      } finally {
        inFlight.current = false;
        if (pendingReload.current) {
          pendingReload.current = false;
          void fetchPage(null);
        }
      }
    },
    [api],
  );

  const refresh = useCallback(() => {
    setState((s) => ({ ...s, refreshing: true }));
    void fetchPage(null);
    refreshBadges();
  }, [fetchPage, refreshBadges]);

  const loadMore = useCallback(() => {
    if (state.hasMore && !state.loadingMore && !state.loading && state.cursor) {
      void fetchPage(state.cursor);
    }
  }, [fetchPage, state.cursor, state.hasMore, state.loading, state.loadingMore]);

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
    const unreadIds = new Set(state.items.filter((i) => !i.read).map((i) => i.id));
    setState((s) => ({ ...s, items: s.items.map((i) => ({ ...i, read: true })) }));
    setNotificationsUnread(0);
    try {
      await api.markAllRead();
    } catch {
      setState((s) => ({
        ...s,
        items: s.items.map((i) => (unreadIds.has(i.id) ? { ...i, read: false } : i)),
      }));
      refreshBadges();
    }
  }, [api, refreshBadges, setNotificationsUnread, state.items]);

  useEffect(() => {
    void fetchPage(null);
  }, [fetchPage]);

  useEffect(() => {
    const offs = [
      realtime.on("NOTIFICATION_CREATED", () => void fetchPage(null)),
      realtime.onConnection((connected, recovered) => {
        if (connected && recovered) void fetchPage(null);
      }),
    ];
    return () => offs.forEach((off) => off());
  }, [realtime, fetchPage]);

  const unread = state.items.some((i) => !i.read);
  return { ...state, unread, refresh, loadMore, markRead, markAllRead };
}
