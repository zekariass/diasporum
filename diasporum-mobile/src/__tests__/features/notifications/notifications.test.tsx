/**
 * Notifications inbox: listing, tap → mark read + target route, mark all read
 * with rollback, empty/error states and target routing rules.
 */

import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { router } from "expo-router";

import NotificationsScreen from "@/features/notifications/screens/notifications-screen";
import { notificationRoute } from "@/features/notifications/utils/notification-route";
import { createNotificationsApi } from "@/features/notifications/services/notifications-api";
import type { NotificationView } from "@/features/notifications/types/notification-types";
import { ApiError } from "@/core/api/api-error";

const mockClient = { get: jest.fn(), post: jest.fn(), delete: jest.fn() };

jest.mock("@/global.css", () => ({}));
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
jest.mock("expo-status-bar", () => ({ StatusBar: () => null }));
jest.mock("ably");
jest.mock("expo-router", () => ({
  router: { push: jest.fn(), back: jest.fn(), canGoBack: () => true },
}));
jest.mock("@/core/session/session-provider", () => ({
  useSession: () => ({
    apiClient: mockClient,
    session: { me: { id: "me", email: "me@test.com" }, memberships: [], activeCommunityId: "k1" },
  }),
}));

const n = (id: string, over: Partial<NotificationView> = {}): NotificationView => ({
  id,
  type: "FOLLOW",
  title: "New follower",
  body: "Abebe started following you",
  targetType: "USER",
  targetId: "u-abebe",
  read: false,
  createdAt: "2026-11-18T10:00:00Z",
  ...over,
});

async function mount() {
  return render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 0, left: 0, right: 0, bottom: 0 },
      }}
    >
      <NotificationsScreen />
    </SafeAreaProvider>,
  );
}

beforeEach(() => jest.clearAllMocks());

describe("notificationRoute", () => {
  it("maps social targets to in-app routes", () => {
    expect(notificationRoute(n("1"))).toBe("/(app)/people/u-abebe");
    expect(notificationRoute(n("2", { targetType: "FEED_POST", targetId: "p1" }))).toBe("/(app)/posts/p1");
    expect(notificationRoute(n("3", { targetType: "CONVERSATION", targetId: "c1" }))).toBe("/(app)/messages/c1");
    expect(notificationRoute(n("4", { targetType: "SOMETHING_ELSE" }))).toBeNull();
    expect(notificationRoute(n("5", { targetId: null }))).toBeNull();
  });
});

describe("createNotificationsApi", () => {
  it("builds inbox URLs", async () => {
    mockClient.get.mockResolvedValue({ items: [], nextCursor: null });
    const api = createNotificationsApi(mockClient as never);
    await api.list("abc/=", 10, true);
    expect(mockClient.get).toHaveBeenCalledWith(
      "/api/v1/notifications?size=10&unreadOnly=true&cursor=abc%2F%3D",
      { authenticated: true },
    );
  });
});

describe("NotificationsScreen", () => {
  it("lists notifications, marks one read on tap and opens its target", async () => {
    mockClient.get.mockResolvedValue({
      items: [n("1"), n("2", { type: "DM_MESSAGE", title: "Selam", body: "hey!", targetType: "CONVERSATION", targetId: "c9", read: true })],
      nextCursor: null,
    });
    mockClient.post.mockResolvedValue(undefined);
    await mount();
    expect(await screen.findByText("New follower")).toBeTruthy();
    expect(screen.getByText("hey!")).toBeTruthy();
    expect(screen.getAllByTestId("unread-dot")).toHaveLength(1);

    await fireEvent.press(screen.getByLabelText("Unread. New follower"));
    expect(mockClient.post).toHaveBeenCalledWith("/api/v1/notifications/1/read", {}, { authenticated: true });
    expect(jest.mocked(router.push)).toHaveBeenCalledWith("/(app)/people/u-abebe");
    await waitFor(() => expect(screen.queryAllByTestId("unread-dot")).toHaveLength(0));
  });

  it("marks all read and restores unread state if that fails", async () => {
    mockClient.get.mockResolvedValue({ items: [n("1"), n("2")], nextCursor: null });
    mockClient.post.mockRejectedValue(new ApiError({ code: "SERVER_ERROR", httpStatus: 500 }));
    await mount();
    await screen.findAllByText("New follower");
    await fireEvent.press(screen.getByText("Mark all read"));
    expect(mockClient.post).toHaveBeenCalledWith("/api/v1/notifications/read-all", {}, { authenticated: true });
    await waitFor(() => expect(screen.getAllByTestId("unread-dot")).toHaveLength(2));
  });

  it("shows the empty state", async () => {
    mockClient.get.mockResolvedValue({ items: [], nextCursor: null });
    await mount();
    expect(await screen.findByText("You're all caught up")).toBeTruthy();
    expect(screen.queryByText("Mark all read")).toBeNull();
  });

  it("shows an error with retry", async () => {
    mockClient.get.mockRejectedValueOnce(new ApiError({ code: "NETWORK_ERROR" }));
    await mount();
    expect(await screen.findByText("Couldn't load notifications")).toBeTruthy();
    mockClient.get.mockResolvedValue({ items: [n("1")], nextCursor: null });
    await fireEvent.press(screen.getByText("Try again"));
    expect(await screen.findByText("New follower")).toBeTruthy();
  });
});
