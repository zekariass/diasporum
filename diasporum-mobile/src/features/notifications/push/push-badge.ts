/**
 * The number on the app icon. Each push sets it to the unread count at that
 * moment, so the app has to bring it back down as notifications are read.
 */
import * as Notifications from "expo-notifications";

export function setAppBadge(unread: number): void {
  void Notifications.setBadgeCountAsync(Math.max(0, unread)).catch(() => {});
}

/** Signing out: the next person on this phone shouldn't see earlier pushes. */
export function clearShownPushes(): void {
  setAppBadge(0);
  void Notifications.dismissAllNotificationsAsync().catch(() => {});
}
