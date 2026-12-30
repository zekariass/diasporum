/**
 * This phone's push token: only on a real device with an EAS project id and
 * permission; registered with PUT /notifications/devices and forgotten on
 * sign-out with POST /notifications/devices/unregister.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Notifications from "expo-notifications";

import type { ApiClient } from "@/core/api/api-client";
import type { AppConfig } from "@/core/config/env";
import {
  expoPushToken,
  registerPushDevice,
  unregisterPushDevice,
} from "@/features/notifications/push/push-device";

const mockDevice = { isDevice: true };
jest.mock("expo-device", () => ({
  get isDevice() {
    return mockDevice.isDevice;
  },
}));
jest.mock("expo-constants", () => ({
  __esModule: true,
  default: { expoConfig: { version: "1.2.3", extra: {} }, easConfig: null },
}));
jest.mock("expo-notifications", () => ({
  AndroidImportance: { HIGH: 4 },
  setNotificationChannelAsync: jest.fn(async () => null),
  getPermissionsAsync: jest.fn(),
  requestPermissionsAsync: jest.fn(),
  getExpoPushTokenAsync: jest.fn(async () => ({ type: "expo", data: "ExponentPushToken[abc]" })),
}));

const N = Notifications as jest.Mocked<typeof Notifications>;
const config = { apiBaseUrl: "https://api.example", easProjectId: "proj-1" } as AppConfig;
const status = (s: string) => ({ status: s }) as never;

beforeEach(async () => {
  jest.clearAllMocks();
  mockDevice.isDevice = true;
  await AsyncStorage.clear();
});

describe("expoPushToken", () => {
  it("asks once when undecided, then returns the token", async () => {
    N.getPermissionsAsync.mockResolvedValue(status("undetermined"));
    N.requestPermissionsAsync.mockResolvedValue(status("granted"));
    await expect(expoPushToken(config, true)).resolves.toBe("ExponentPushToken[abc]");
    expect(N.requestPermissionsAsync).toHaveBeenCalledTimes(1);
    expect(N.getExpoPushTokenAsync).toHaveBeenCalledWith({ projectId: "proj-1" });
  });

  it("doesn't ask when told not to, or when the user already said no", async () => {
    N.getPermissionsAsync.mockResolvedValue(status("undetermined"));
    await expect(expoPushToken(config, false)).resolves.toBeNull();
    N.getPermissionsAsync.mockResolvedValue(status("denied"));
    await expect(expoPushToken(config, true)).resolves.toBeNull();
    expect(N.requestPermissionsAsync).not.toHaveBeenCalled();
    expect(N.getExpoPushTokenAsync).not.toHaveBeenCalled();
  });

  it("does nothing on a simulator or without an EAS project", async () => {
    N.getPermissionsAsync.mockResolvedValue(status("granted"));
    mockDevice.isDevice = false;
    await expect(expoPushToken(config, true)).resolves.toBeNull();
    mockDevice.isDevice = true;
    await expect(expoPushToken({ ...config, easProjectId: "" }, true)).resolves.toBeNull();
    expect(N.getPermissionsAsync).not.toHaveBeenCalled();
  });
});

describe("registering and unregistering", () => {
  it("registers the token with the platform and app version", async () => {
    const put = jest.fn(async () => undefined);
    await registerPushDevice({ put } as unknown as ApiClient, "ExponentPushToken[abc]");
    expect(put).toHaveBeenCalledWith(
      "/api/v1/notifications/devices",
      { token: "ExponentPushToken[abc]", platform: "IOS", appVersion: "1.2.3" },
      { authenticated: true },
    );
  });

  it("unregisters the stored token with the outgoing access token", async () => {
    const put = jest.fn(async () => undefined);
    await registerPushDevice({ put } as unknown as ApiClient, "ExponentPushToken[abc]");
    const fetchMock = jest.fn(async () => ({ ok: true }) as Response);
    global.fetch = fetchMock as unknown as typeof fetch;

    await unregisterPushDevice(config, "access-1");

    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.example/api/v1/notifications/devices/unregister",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ token: "ExponentPushToken[abc]" }),
        headers: expect.objectContaining({ Authorization: "Bearer access-1" }),
      }),
    );
  });

  it("skips the call without a token and never throws", async () => {
    const fetchMock = jest.fn(async () => {
      throw new Error("offline");
    });
    global.fetch = fetchMock as unknown as typeof fetch;
    await expect(unregisterPushDevice(config, "access-1")).resolves.toBeUndefined();
    expect(fetchMock).not.toHaveBeenCalled();

    await AsyncStorage.setItem("diasporum:push-token", "t");
    await expect(unregisterPushDevice(config, "access-1")).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
