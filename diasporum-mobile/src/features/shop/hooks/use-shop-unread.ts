import { useCallback, useMemo, useState } from "react";
import { useFocusEffect } from "expo-router";

import { useSession } from "@/core/session/session-provider";
import { createMessagingApi } from "@/features/messaging/services/messaging-api";

/** Unread count across shop-mailbox conversations, refreshed on focus. */
export function useShopUnread() {
  const { apiClient } = useSession();
  const api = useMemo(() => createMessagingApi(apiClient), [apiClient]);
  const [unread, setUnread] = useState(0);

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      api
        .unreadCount({ mailbox: ["SHOP"] })
        .then((count) => {
          if (cancelled) return;
          setUnread(count.messages);
        })
        .catch(() => {});
      return () => {
        cancelled = true;
      };
    }, [api]),
  );

  return unread;
}
