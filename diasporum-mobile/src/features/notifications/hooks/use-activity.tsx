/**
 * ActivityProvider — app-wide social activity for the signed-in user.
 *
 *  - Holds the shared Centrifugo connection for the whole authenticated session
 *    (refcounted, so messaging screens reuse it), which makes inbox/thread
 *    updates and badges live everywhere, not only while Messages is open.
 *  - Presence: heartbeats every 30 s while the app is foregrounded and an
 *    explicit offline signal when it backgrounds — without this nobody ever
 *    appears online to their conversation partners.
 *  - Badges: unread messages (+ pending requests) and unread notifications,
 *    refreshed from REST on the relevant realtime events, on reconnect and on
 *    returning to the foreground. REST stays the source of truth.
 */

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { AppState } from "react-native";

import { useSession } from "@/core/session/session-provider";
import { useMessagingRealtime } from "@/features/messaging/hooks/use-realtime";
import { createMessagingApi } from "@/features/messaging/services/messaging-api";
import { setAppBadge } from "../push/push-badge";
import { createNotificationsApi } from "../services/notifications-api";

export const PRESENCE_HEARTBEAT_MS = 30_000;
const REFRESH_DEBOUNCE_MS = 400;

export interface ActivityState {
  /** Unread direct messages plus incoming pending message requests. */
  messagesUnread: number;
  notificationsUnread: number;
  /** Re-reads both counts from REST. */
  refresh: () => void;
  /** Optimistic local adjustment after marking notifications read. */
  setNotificationsUnread: (n: number | ((prev: number) => number)) => void;
}

const noop = () => {};
const ActivityContext = createContext<ActivityState>({
  messagesUnread: 0,
  notificationsUnread: 0,
  refresh: noop,
  setNotificationsUnread: noop,
});

export function useActivity(): ActivityState {
  return useContext(ActivityContext);
}

export function ActivityProvider({ children }: { children: ReactNode }) {
  const { apiClient, session } = useSession();
  const userId = session?.me.id;
  const realtime = useMessagingRealtime();
  const messaging = useMemo(() => createMessagingApi(apiClient), [apiClient]);
  const notifications = useMemo(() => createNotificationsApi(apiClient), [apiClient]);
  const [messagesUnread, setMessagesUnread] = useState(0);
  const [notificationsUnread, setNotificationsUnread] = useState(0);
  const loaded = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const load = useCallback(async () => {
    const [m, n] = await Promise.allSettled([
      // Dating conversations badge in their own section, not here.
      messaging.unreadCount({ excludeMailbox: ["DATING"] }),
      notifications.unreadCount(),
    ]);
    if (m.status === "fulfilled") setMessagesUnread(m.value.total);
    if (n.status === "fulfilled") {
      setNotificationsUnread(n.value.unread);
      // Also when the count is unchanged here: a push may have moved the icon's number.
      setAppBadge(n.value.unread);
      loaded.current = true;
    }
  }, [messaging, notifications]);

  const refresh = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      timer.current = null;
      void load();
    }, REFRESH_DEBOUNCE_MS);
  }, [load]);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  // Notifications read in the app: the icon's number follows.
  useEffect(() => {
    if (loaded.current) setAppBadge(notificationsUnread);
  }, [notificationsUnread]);

  // Live badge refreshes.
  useEffect(() => {
    const offs = [
      realtime.on("MESSAGE_CREATED", refresh),
      realtime.on("MESSAGE_READ", refresh),
      realtime.on("CONVERSATION_UPDATED", refresh),
      realtime.on("NOTIFICATION_CREATED", refresh),
      realtime.on("MATCHMAKING_MATCHED", refresh),
      realtime.onConnection((connected, recovered) => {
        if (connected && recovered) refresh();
      }),
    ];
    return () => offs.forEach((off) => off());
  }, [realtime, refresh]);

  // Foreground lifecycle: counts + presence heartbeat.
  useEffect(() => {
    if (!userId) return;
    let interval: ReturnType<typeof setInterval> | null = null;
    const stopHeartbeat = () => {
      if (interval) clearInterval(interval);
      interval = null;
    };
    const foreground = () => {
      void load();
      void messaging.heartbeat();
      stopHeartbeat();
      interval = setInterval(() => void messaging.heartbeat(), PRESENCE_HEARTBEAT_MS);
    };
    if (AppState.currentState !== "background") foreground();
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        foreground();
      } else if (state === "background") {
        stopHeartbeat();
        void messaging.goOffline();
      }
    });
    return () => {
      sub.remove();
      stopHeartbeat();
      void messaging.goOffline();
    };
  }, [userId, load, messaging]);

  const value = useMemo<ActivityState>(
    () => ({ messagesUnread, notificationsUnread, refresh, setNotificationsUnread }),
    [messagesUnread, notificationsUnread, refresh],
  );
  return <ActivityContext.Provider value={value}>{children}</ActivityContext.Provider>;
}
