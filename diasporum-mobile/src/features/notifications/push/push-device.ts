/**
 * This phone's Expo push token: permission, the Android channel, getting the
 * token, and telling the backend about it (PUT /notifications/devices) or
 * forgetting it (POST /notifications/devices/unregister).
 *
 * Push needs a real device, a development or store build (not Expo Go) and an
 * EAS project id; without any of them registration quietly does nothing.
 */
import { Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import Constants from "expo-constants";
import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import { AndroidImportance } from "expo-notifications";

import type { ApiClient } from "@/core/api/api-client";
import type { AppConfig } from "@/core/config/env";

const DEVICES = "/api/v1/notifications/devices";
/** Device-level, not personal: the token belongs to the phone, not the user. */
const TOKEN_KEY = "diasporum:push-token";
const UNREGISTER_TIMEOUT_MS = 4000;

export type PushPermission = "granted" | "denied" | "undetermined";

export function easProjectId(config: AppConfig): string | null {
  const fromConfig = Constants.expoConfig?.extra?.eas?.projectId as string | undefined;
  return config.easProjectId || fromConfig || Constants.easConfig?.projectId || null;
}

export async function ensureAndroidChannel(): Promise<void> {
  if (Platform.OS !== "android") return;
  await Notifications.setNotificationChannelAsync("default", {
    name: "Notifications",
    importance: AndroidImportance.HIGH,
  });
}

export async function pushPermission(): Promise<PushPermission> {
  const { status } = await Notifications.getPermissionsAsync();
  return status as PushPermission;
}

/**
 * The Expo push token, asking for permission first when `ask` is true and the
 * user hasn't decided yet. Null when push isn't possible or isn't allowed.
 */
export async function expoPushToken(config: AppConfig, ask: boolean): Promise<string | null> {
  if (!Device.isDevice) return null;
  const projectId = easProjectId(config);
  if (!projectId) return null;
  // Android 13+ only shows the permission prompt once a channel exists.
  await ensureAndroidChannel();
  let status = await pushPermission();
  if (status === "undetermined" && ask) {
    status = (await Notifications.requestPermissionsAsync()).status as PushPermission;
  }
  if (status !== "granted") return null;
  const { data } = await Notifications.getExpoPushTokenAsync({ projectId });
  return data;
}

export async function registerPushDevice(client: ApiClient, token: string): Promise<void> {
  await client.put(
    DEVICES,
    {
      token,
      platform: Platform.OS === "ios" ? "IOS" : "ANDROID",
      appVersion: Constants.expoConfig?.version ?? undefined,
    },
    { authenticated: true },
  );
  await AsyncStorage.setItem(TOKEN_KEY, token).catch(() => {});
}

/**
 * Stops pushes to this phone for the account signing out. Best effort and
 * bounded in time: signing out never waits on it for long or fails because
 * of it. Uses a plain fetch with the outgoing access token because it runs
 * while the session is being torn down.
 */
export async function unregisterPushDevice(config: AppConfig, accessToken: string): Promise<void> {
  const token = await AsyncStorage.getItem(TOKEN_KEY).catch(() => null);
  if (!token) return;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UNREGISTER_TIMEOUT_MS);
  try {
    await fetch(`${config.apiBaseUrl}${DEVICES}/unregister`, {
      method: "POST",
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ token }),
    });
  } catch {
    /* best effort */
  } finally {
    clearTimeout(timer);
  }
}
