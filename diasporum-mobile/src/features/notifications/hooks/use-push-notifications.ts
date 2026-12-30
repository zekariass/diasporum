/**
 * Push notifications for the signed-in user, mounted once in the (app) layout:
 *
 * - Registers this phone's Expo push token with the backend, asking for
 *   permission the first time (the OS shows its prompt once; a "no" is never
 *   asked again here) and again whenever the token changes.
 * - Tapping a notification opens what it is about (same routing as the
 *   in-app Notifications list) and marks it read, also when the tap launched
 *   the app.
 */
import { useEffect } from "react";
import * as Notifications from "expo-notifications";
import { useRouter } from "expo-router";

import { appConfig } from "@/core/config/env";
import { useSession } from "@/core/session/session-provider";

import { expoPushToken, registerPushDevice } from "../push/push-device";
import { pushData, pushRoute } from "../push/push-route";
import { createNotificationsApi } from "../services/notifications-api";

export function usePushNotifications(): void {
  const { apiClient, session } = useSession();
  const router = useRouter();
  const userId = session?.me?.id ?? null;

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    const register = async (ask: boolean) => {
      try {
        const token = await expoPushToken(appConfig, ask);
        if (token && !cancelled) await registerPushDevice(apiClient, token);
      } catch {
        /* best effort: retried on the next launch or token change */
      }
    };
    void register(true);
    const sub = Notifications.addPushTokenListener(() => void register(false));
    return () => {
      cancelled = true;
      sub.remove();
    };
  }, [apiClient, userId]);

  useEffect(() => {
    if (!userId) return;
    const open = (response: Notifications.NotificationResponse) => {
      const data = pushData(response.notification.request.content.data);
      if (data.notificationId) {
        void createNotificationsApi(apiClient)
          .markRead(data.notificationId)
          .catch(() => {});
      }
      Notifications.clearLastNotificationResponse();
      router.push(pushRoute(data) as never);
    };
    // A tap that launched the app arrives before this listener exists.
    const launched = Notifications.getLastNotificationResponse();
    if (launched) open(launched);
    const sub = Notifications.addNotificationResponseReceivedListener(open);
    return () => sub.remove();
  }, [apiClient, router, userId]);
}
