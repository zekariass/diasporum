/**
 * Where tapping an in-app notification goes, from its target reference.
 * Unknown targets return null — the row is still marked read.
 */

import type { NotificationView } from "../types/notification-types";

const TARGET_ROUTES: Record<string, (id: string) => string> = {
  USER: (id) => `/(app)/people/${id}`,
  FEED_POST: (id) => `/(app)/posts/${id}`,
  CONVERSATION: (id) => `/(app)/messages/${id}`,
  EVENT: (id) => `/(app)/events/${id}`,
  COMMUNITY: (id) => `/(app)/community/${id}`,
  MATCHMAKING_MATCH: () => "/(app)/matchmaking/matches",
};

export function notificationRoute(n: NotificationView): string | null {
  if (!n.targetType || !n.targetId) return null;
  const route = TARGET_ROUTES[n.targetType];
  return route ? route(encodeURIComponent(n.targetId)) : null;
}

type IconKey =
  | "person-add"
  | "chatbubble"
  | "chatbubble-ellipses"
  | "heart"
  | "return-down-forward"
  | "mail-unread"
  | "calendar"
  | "sparkles"
  | "briefcase"
  | "notifications";

/** Icon per notification type (Ionicons names). */
export function notificationIcon(type: string): IconKey {
  switch (type) {
    case "FOLLOW":
      return "person-add";
    case "COMMENT":
      return "chatbubble";
    case "REPLY":
      return "return-down-forward";
    case "REACTION":
      return "heart";
    case "DM_MESSAGE":
      return "chatbubble-ellipses";
    case "DM_REQUEST":
      return "mail-unread";
    default:
      if (type.startsWith("EVENT_")) return "calendar";
      if (type.startsWith("MATCHMAKING_")) return "sparkles";
      if (type.startsWith("JOB_")) return "briefcase";
      return "notifications";
  }
}
