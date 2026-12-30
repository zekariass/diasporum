/**
 * How a push that arrives while the app is open is shown: as a normal
 * banner with sound, like when the app is closed. Set once at startup.
 */
import * as Notifications from "expo-notifications";

export function showPushInForeground(): void {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldPlaySound: true,
      shouldSetBadge: true,
      shouldShowBanner: true,
      shouldShowList: true,
    }),
  });
}
