/**
 * ActivityProvider: presence heartbeat while foregrounded (offline on
 * background), unread badges from REST, and a live refresh on realtime events.
 */

import React from "react";
import { AppState, Text } from "react-native";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import * as Notifications from "expo-notifications";

import { ActivityProvider, PRESENCE_HEARTBEAT_MS, useActivity } from "@/features/notifications/hooks/use-activity";

const mockMessaging = {
  unreadCount: jest.fn(),
  heartbeat: jest.fn(() => Promise.resolve()),
  goOffline: jest.fn(() => Promise.resolve()),
};
const mockNotifications = { unreadCount: jest.fn() };
const mockGroups = { list: jest.fn(), invites: jest.fn() };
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
jest.mock("@/features/groups/services/groups-api", () => ({
  createGroupsApi: () => mockGroups,
}));

jest.mock("expo-notifications", () => ({ setBadgeCountAsync: jest.fn(async () => true) }));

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
  mockGroups.list.mockResolvedValue([]);
  mockGroups.invites.mockResolvedValue([]);
  jest.spyOn(AppState, "addEventListener").mockImplementation((_type, listener) => {
    appStateListener = listener as (s: string) => void;
    return { remove: jest.fn() } as never;
  });
});

afterEach(() => jest.useRealTimers());

describe("ActivityProvider", () => {
  it("keeps the app icon's number equal to the unread notifications", async () => {
    function ReadAll() {
      const { setNotificationsUnread } = useActivity();
      return <Text onPress={() => setNotificationsUnread(0)}>Read all</Text>;
    }
    await act(async () => {
      render(<ActivityProvider><ReadAll /></ActivityProvider>);
    });
    expect(Notifications.setBadgeCountAsync).toHaveBeenLastCalledWith(4);
    await act(async () => fireEvent.press(screen.getByText("Read all")));
    expect(Notifications.setBadgeCountAsync).toHaveBeenLastCalledWith(0);
    // A push raised the icon's number while the app was away; nothing is unread.
    mockNotifications.unreadCount.mockResolvedValue({ unread: 0 });
    (Notifications.setBadgeCountAsync as jest.Mock).mockClear();
    await act(async () => appStateListener?.("active"));
    expect(Notifications.setBadgeCountAsync).toHaveBeenLastCalledWith(0);
  });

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

  it("adds unread groups (not those set to Off) and group invites to the messages badge", async () => {
    mockGroups.list.mockResolvedValue([
      { id: "g1", unreadCount: 2, notificationLevel: "ALL" },
      { id: "g2", unreadCount: 1, notificationLevel: "MENTIONS" },
      { id: "g3", unreadCount: 9, notificationLevel: "OFF" },
    ]);
    mockGroups.invites.mockResolvedValue([{ groupId: "g4" }]);
    await act(async () => {
      render(<ActivityProvider><Badges /></ActivityProvider>);
    });
    expect(screen.getByText("m=7 n=4")).toBeTruthy();
  });

  it("keeps the other badges when the groups request fails", async () => {
    mockGroups.list.mockRejectedValue(new Error("offline"));
    mockGroups.invites.mockRejectedValue(new Error("offline"));
    await act(async () => {
      render(<ActivityProvider><Badges /></ActivityProvider>);
    });
    expect(screen.getByText("m=3 n=4")).toBeTruthy();
  });

  it("refreshes on my own group read, not on other members' reads", async () => {
    await act(async () => {
      render(<ActivityProvider><Badges /></ActivityProvider>);
    });
    mockGroups.list.mockClear();
    const onRead = mockHandlers.get("GROUP_READ") as unknown as (e: { readerId?: string }) => void;
    await act(async () => {
      onRead({ readerId: "someone-else" });
      jest.advanceTimersByTime(500);
    });
    expect(mockGroups.list).not.toHaveBeenCalled();
    await act(async () => {
      onRead({ readerId: "me" });
      jest.advanceTimersByTime(500);
    });
    expect(mockGroups.list).toHaveBeenCalledTimes(1);
  });
});
