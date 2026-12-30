/**
 * Signed in, the app registers this phone for push and, when a notification
 * is tapped (also the tap that launched the app), marks it read and opens it.
 */
import * as Notifications from "expo-notifications";
import { act, renderHook, waitFor } from "@testing-library/react-native";

import { usePushNotifications } from "@/features/notifications/hooks/use-push-notifications";

const mockPush = jest.fn();
const mockMarkRead = jest.fn(async () => undefined);
const mockRegister = jest.fn(async () => undefined);
const mockToken = jest.fn(async (): Promise<string | null> => "ExponentPushToken[abc]");
const mockSession = { session: { me: { id: "u1" } } as { me: { id: string } } | null, apiClient: {} };

jest.mock("@/core/config/env", () => ({ appConfig: { easProjectId: "proj-1" } }));
jest.mock("@/core/session/session-provider", () => ({ useSession: () => mockSession }));
jest.mock("expo-router", () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock("@/features/notifications/push/push-device", () => ({
  expoPushToken: (...args: unknown[]) => mockToken(...(args as [])),
  registerPushDevice: (...args: unknown[]) => mockRegister(...(args as [])),
}));
jest.mock("@/features/notifications/services/notifications-api", () => ({
  createNotificationsApi: () => ({ markRead: mockMarkRead }),
}));

type Listener = (r: unknown) => void;
const listeners: { response: Listener[]; token: Listener[] } = { response: [], token: [] };
let mockLaunched: unknown = null;
jest.mock("expo-notifications", () => ({
  addPushTokenListener: (fn: Listener) => {
    listeners.token.push(fn);
    return { remove: () => listeners.token.splice(listeners.token.indexOf(fn), 1) };
  },
  addNotificationResponseReceivedListener: (fn: Listener) => {
    listeners.response.push(fn);
    return { remove: () => listeners.response.splice(listeners.response.indexOf(fn), 1) };
  },
  getLastNotificationResponse: () => mockLaunched,
  clearLastNotificationResponse: jest.fn(),
}));

const response = (data: Record<string, unknown>) => ({
  notification: { request: { content: { data } } },
});

beforeEach(() => {
  jest.clearAllMocks();
  listeners.response = [];
  listeners.token = [];
  mockLaunched = null;
  mockSession.session = { me: { id: "u1" } };
  mockToken.mockResolvedValue("ExponentPushToken[abc]");
});

it("registers the token, asking for permission, and again when it changes", async () => {
  await renderHook(() => usePushNotifications());
  await waitFor(() => expect(mockRegister).toHaveBeenCalledWith({}, "ExponentPushToken[abc]"));
  expect(mockToken).toHaveBeenLastCalledWith({ easProjectId: "proj-1" }, true);

  await act(async () => {
    listeners.token[0]({ data: "new" });
  });
  await waitFor(() => expect(mockRegister).toHaveBeenCalledTimes(2));
  expect(mockToken).toHaveBeenLastCalledWith({ easProjectId: "proj-1" }, false);
});

it("doesn't register without a token or when signed out", async () => {
  mockToken.mockResolvedValue(null);
  const first = await renderHook(() => usePushNotifications());
  await waitFor(() => expect(mockToken).toHaveBeenCalled());
  expect(mockRegister).not.toHaveBeenCalled();
  await first.unmount();

  jest.clearAllMocks();
  mockSession.session = null;
  await renderHook(() => usePushNotifications());
  expect(mockToken).not.toHaveBeenCalled();
  expect(listeners.response).toHaveLength(0);
});

it("opens a tapped notification and marks it read", async () => {
  await renderHook(() => usePushNotifications());
  await act(async () => {
    listeners.response[0](
      response({ notificationId: "n1", type: "COMMENT", targetType: "FEED_POST", targetId: "p1" }),
    );
  });
  expect(mockPush).toHaveBeenCalledWith("/(app)/posts/p1");
  expect(mockMarkRead).toHaveBeenCalledWith("n1");
  expect(Notifications.clearLastNotificationResponse).toHaveBeenCalled();
});

it("opens the tap that launched the app, or Notifications when it has no target", async () => {
  mockLaunched = response({ notificationId: "n2", type: "SOMETHING_NEW" });
  await renderHook(() => usePushNotifications());
  expect(mockPush).toHaveBeenCalledWith("/(app)/notifications");
  expect(mockMarkRead).toHaveBeenCalledWith("n2");
});
