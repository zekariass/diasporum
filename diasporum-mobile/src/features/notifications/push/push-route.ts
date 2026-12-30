/**
 * Where tapping a push notification goes. The backend sends the same
 * (type, targetType, targetId) as the in-app notification, so this reuses the
 * inbox's routing. No route (unknown target, removed content) → Notifications.
 */
import { notificationRoute } from "../utils/notification-route";

export const NOTIFICATIONS_ROUTE = "/(app)/notifications";

export interface PushData {
  notificationId: string | null;
  type: string | null;
  targetType: string | null;
  targetId: string | null;
}

const text = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);

export function pushData(raw: Record<string, unknown> | null | undefined): PushData {
  return {
    notificationId: text(raw?.notificationId),
    type: text(raw?.type),
    targetType: text(raw?.targetType),
    targetId: text(raw?.targetId),
  };
}

export function pushRoute(data: PushData): string {
  if (!data.type) return NOTIFICATIONS_ROUTE;
  const route = notificationRoute({
    type: data.type,
    targetType: data.targetType,
    targetId: data.targetId,
  });
  return route ?? NOTIFICATIONS_ROUTE;
}
