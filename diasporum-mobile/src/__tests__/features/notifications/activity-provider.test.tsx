/**
 * ActivityProvider: presence heartbeat while foregrounded (offline on
 * background), unread badges from REST, and a live refresh on realtime events.
 */

import React from "react";
import { AppState, Text } from "react-native";
import { act, render, screen } from "@testing-library/react-native";

import { ActivityProvider, PRESENCE_HEARTBEAT_MS, useActivity } from "@/features/notifications/hooks/use-activity";

const mockMessaging = {
  unreadCount: jest.fn(),
  heartbeat: jest.fn(() => Promise.resolve()),
  goOffline: jest.fn(() => Promise.resolve()),
};
const mockNotifications = { unreadCount: jest.fn() };
const mockHandlers = new Map<string, () => void>();
const mockRealtime = {
  on: (type: string, h: () => void) => {
    mockHandlers.set(type, h);
    return () => mockHandlers.delete(type);
  },
  onConnection: () => () => {},
};

jest.mock("@/core/session/session-provider", () => ({
  useSession: () => ({ apiClient: {}, session: { me: { id: "me" } } }),
}));
jest.mock("@/features/messaging/hooks/use-realtime", () => ({
  useMessagingRealtime: () => mockRealtime,
}));
jest.mock("@/features/messaging/services/messaging-api", () => ({
  createMessagingApi: () => mockMessaging,
}));
jest.mock("@/features/notifications/services/notifications-api", () => ({
  createNotificationsApi: () => mockNotifications,
}));

function Badges() {
  const { messagesUnread, notificationsUnread } = useActivity();
  return <Text>{`m=${messagesUnread} n=${notificationsUnread}`}</Text>;
}

let appStateListener: ((s: string) => void) | null = null;

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  mockHandlers.clear();
  mockMessaging.unreadCount.mockResolvedValue({ messages: 2, pendingRequests: 1, total: 3 });
  mockNotifications.unreadCount.mockResolvedValue({ unread: 4 });
  jest.spyOn(AppState, "addEventListener").mockImplementation((_type, listener) => {
    appStateListener = listener as (s: string) => void;
    return { remove: jest.fn() } as never;
  });
});

afterEach(() => jest.useRealTimers());

describe("ActivityProvider", () => {
  it("loads badges and heartbeats presence while foregrounded", async () => {
    await act(async () => {
      render(<ActivityProvider><Badges /></ActivityProvider>);
    });
    expect(screen.getByText("m=3 n=4")).toBeTruthy();
    expect(mockMessaging.heartbeat).toHaveBeenCalledTimes(1);
    await act(async () => {
      jest.advanceTimersByTime(PRESENCE_HEARTBEAT_MS);
    });
    expect(mockMessaging.heartbeat).toHaveBeenCalledTimes(2);

    await act(async () => appStateListener?.("background"));
    expect(mockMessaging.goOffline).toHaveBeenCalled();
    await act(async () => {
      jest.advanceTimersByTime(PRESENCE_HEARTBEAT_MS * 3);
    });
    expect(mockMessaging.heartbeat).toHaveBeenCalledTimes(2); // stopped in background
  });

  it("refreshes badges when a notification arrives in realtime", async () => {
    await act(async () => {
      render(<ActivityProvider><Badges /></ActivityProvider>);
    });
    mockNotifications.unreadCount.mockResolvedValue({ unread: 5 });
    await act(async () => {
      mockHandlers.get("NOTIFICATION_CREATED")?.();
      jest.advanceTimersByTime(500);
    });
    expect(screen.getByText("m=3 n=5")).toBeTruthy();
  });
});
