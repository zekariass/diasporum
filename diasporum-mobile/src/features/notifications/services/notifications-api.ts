/**
 * Notifications API — the signed-in user's in-app inbox
 * (NotificationController, /api/v1/notifications).
 */

import type { ApiClient } from "@/core/api/api-client";
import type {
  NotificationPage,
  NotificationUnreadCount,
} from "../types/notification-types";

const BASE = "/api/v1/notifications";

export function createNotificationsApi(client: ApiClient) {
  return {
    list: (cursor?: string | null, size = 20, unreadOnly = false) =>
      client.get<NotificationPage>(
        `${BASE}?size=${size}${unreadOnly ? "&unreadOnly=true" : ""}${
          cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""
        }`,
        { authenticated: true },
      ),

    unreadCount: () =>
      client.get<NotificationUnreadCount>(`${BASE}/unread-count`, {
        authenticated: true,
      }),

    markRead: (id: string) =>
      client.post(`${BASE}/${id}/read`, {}, { authenticated: true }),

    markAllRead: () =>
      client.post<{ updated: number }>(`${BASE}/read-all`, {}, { authenticated: true }),
  };
}

export type NotificationsApi = ReturnType<typeof createNotificationsApi>;
