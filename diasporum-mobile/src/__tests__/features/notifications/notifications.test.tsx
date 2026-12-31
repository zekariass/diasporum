/**
 * Notifications inbox: listing, tap → mark read + target route, mark all read
 * with rollback, empty/error states and target routing rules.
 */

import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { router } from "expo-router";

import NotificationsScreen from "@/features/notifications/screens/notifications-screen";
import {
  notificationIcon,
  notificationRoute,
  notificationTone,
} from "@/features/notifications/utils/notification-route";
import { groupKeyFor, groupNotifications } from "@/features/notifications/utils/group-notifications";
import { mergeFirstPage } from "@/features/notifications/hooks/use-notifications";
import { createNotificationsApi } from "@/features/notifications/services/notifications-api";
import type { NotificationView } from "@/features/notifications/types/notification-types";
import { ApiError } from "@/core/api/api-error";

const mockClient = { get: jest.fn(), post: jest.fn(), delete: jest.fn() };

jest.mock("@/global.css", () => ({}));
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
jest.mock("expo-status-bar", () => ({ StatusBar: () => null }));
jest.mock("centrifuge");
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
    expect(notificationRoute(n("5b", { targetType: null }))).toBeNull();
  });

  // One row per (type, targetType) pair the backend actually produces.
  it.each([
    ["COMMENT", "FEED_POST", "p1", "/(app)/posts/p1"],
    ["REPLY", "FEED_POST", "p1", "/(app)/posts/p1"],
    ["REACTION", "FEED_POST", "p1", "/(app)/posts/p1"],
    ["FOLLOW", "USER", "u1", "/(app)/people/u1"],
    ["DM_MESSAGE", "CONVERSATION", "c1", "/(app)/messages/c1"],
    ["DM_REQUEST", "CONVERSATION", "c1", "/(app)/messages/c1"],
    ["EVENT_UPDATE", "EVENT", "e1", "/(app)/events/e1"],
    ["EVENT_REMINDER", "EVENT", "e1", "/(app)/events/e1"],
    ["EVENT_TICKET_PURCHASED", "EVENT", "e1", "/(app)/events/tickets"],
    ["EVENT_PAYOUT", "EVENT", "e1", "/(app)/events/sales/e1"],
    ["SYSTEM", "COMMUNITY", "k1", "/(app)/community/k1"],
    ["MATCHMAKING_MATCH", "MATCHMAKING_MATCH", "m1", "/(app)/matchmaking/matches/m1"],
    ["MATCHMAKING_LIKE", "MATCHMAKING_PROFILE", "h1", "/(app)/matchmaking/profile/h1"],
    ["BILLING_RENEWAL_REMINDER", "BILLING_SUBSCRIPTION", "s1", "/(app)/billing"],
    ["MARKETPLACE_ORDER_UPDATE", "SHOP_ORDER", "o1", "/(app)/shop/orders/o1"],
    ["MARKETPLACE_SHIPMENT_UPDATE", "SHOP_ORDER", "o1", "/(app)/shop/orders/o1"],
    ["MARKETPLACE_RETURN_UPDATE", "SHOP_ORDER", "o1", "/(app)/shop/orders/o1"],
    ["MARKETPLACE_ORDER_UPDATE", "SELLER_ORDER", "so1", "/(app)/shop/seller"],
    ["MARKETPLACE_LOW_STOCK", "SHOP", "sh1", "/(app)/shop/seller"],
    ["MARKETPLACE_PAYOUT_UPDATE", "SHOP", "acct1", "/(app)/shop/seller"],
    ["MARKETPLACE_ACCOUNT_ACTION_REQUIRED", "SHOP", null, "/(app)/shop/seller"],
    ["MODERATION", "SHOP", "sh1", "/(app)/shop/seller"],
  ])("routes %s -> %s", (type, targetType, targetId, expected) => {
    expect(notificationRoute(n("x", { type, targetType, targetId }))).toBe(expected);
  });

  it("does not open content that moderation removed", () => {
    expect(notificationRoute(n("m1", { type: "MODERATION", targetType: "FEED_POST", targetId: "p1" }))).toBeNull();
    expect(notificationRoute(n("m2", { type: "MODERATION", targetType: "FEED_COMMENT", targetId: "c1" }))).toBeNull();
  });

  it("encodes ids", () => {
    expect(notificationRoute(n("e", { targetId: "a/b" }))).toBe("/(app)/people/a%2Fb");
  });

  it("gives every produced type an icon and a tone", () => {
    expect(notificationIcon("FOLLOW")).toBe("person-add");
    expect(notificationIcon("MARKETPLACE_LOW_STOCK")).toBe("bag-handle");
    expect(notificationIcon("BILLING_RENEWAL_REMINDER")).toBe("card");
    expect(notificationIcon("MODERATION")).toBe("shield-checkmark");
    expect(notificationIcon("SOMETHING_NEW")).toBe("notifications");
    expect(notificationTone("REACTION")).toBe("like");
    expect(notificationTone("EVENT_UPDATE")).toBe("event");
    expect(notificationTone("SOMETHING_NEW")).toBe("neutral");
  });
});

describe("groupNotifications", () => {
  const now = new Date(2026, 10, 18, 15, 0, 0); // Wed 18 Nov 2026, local
  const at = (days: number, hour = 9) => new Date(2026, 10, 18 - days, hour).toISOString();

  it("buckets by local calendar day and keeps order", () => {
    const items = [
      n("a", { createdAt: at(0, 14) }),
      n("b", { createdAt: at(0, 1) }),
      n("c", { createdAt: at(1, 23) }),
      n("d", { createdAt: at(3) }),
      n("e", { createdAt: at(6) }),
      n("f", { createdAt: at(7) }),
      n("g", { createdAt: at(40) }),
    ];
    const groups = groupNotifications(items, now);
    expect(groups.map((g) => g.title)).toEqual(["Today", "Yesterday", "This week", "Earlier"]);
    expect(groups.map((g) => g.data.map((i) => i.id).join(""))).toEqual(["ab", "c", "de", "fg"]);
  });

  it("omits empty groups and survives bad or future timestamps", () => {
    expect(groupNotifications([], now)).toEqual([]);
    expect(groupKeyFor("not-a-date", now)).toBe("earlier");
    expect(groupKeyFor(new Date(2026, 10, 19, 9).toISOString(), now)).toBe("today");
    expect(groupNotifications([n("a", { createdAt: at(2) })], now).map((g) => g.key)).toEqual(["week"]);
  });
});

describe("mergeFirstPage", () => {
  it("puts new rows on top and refreshes known ones without dropping older pages", () => {
    const merged = mergeFirstPage(
      [n("2", { read: false }), n("1"), n("0")],
      [n("3"), n("2", { read: true })],
    );
    expect(merged.map((i) => i.id)).toEqual(["3", "2", "1", "0"]);
    expect(merged.find((i) => i.id === "2")?.read).toBe(true);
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

    await fireEvent.press(screen.getByLabelText(/^Unread. New follower/));
    expect(mockClient.post).toHaveBeenCalledWith("/api/v1/notifications/1/read", {}, { authenticated: true });
    expect(jest.mocked(router.push)).toHaveBeenCalledWith("/(app)/people/u-abebe");
    await waitFor(() => expect(screen.queryAllByTestId("unread-dot")).toHaveLength(0));
  });

  it("marks all read and restores unread state if that fails", async () => {
    mockClient.get.mockResolvedValue({ items: [n("1"), n("2")], nextCursor: null });
    mockClient.post.mockRejectedValue(new ApiError({ code: "SERVER_ERROR", httpStatus: 500 }));
    await mount();
    await screen.findAllByText("New follower");
    await fireEvent.press(screen.getByLabelText("Mark all notifications as read"));
    expect(mockClient.post).toHaveBeenCalledWith("/api/v1/notifications/read-all", {}, { authenticated: true });
    await waitFor(() => expect(screen.getAllByTestId("unread-dot")).toHaveLength(2));
  });

  it("shows the empty state", async () => {
    mockClient.get.mockResolvedValue({ items: [], nextCursor: null });
    await mount();
    expect(await screen.findByText("You're all caught up")).toBeTruthy();
    expect(screen.queryByLabelText("Mark all notifications as read")).toBeNull();
  });

  it("shows an error with retry", async () => {
    mockClient.get.mockRejectedValueOnce(new ApiError({ code: "NETWORK_ERROR" }));
    await mount();
    expect(await screen.findByText("Couldn't load notifications")).toBeTruthy();
    mockClient.get.mockResolvedValue({ items: [n("1")], nextCursor: null });
    await fireEvent.press(screen.getByText("Try again"));
    expect(await screen.findByText("New follower")).toBeTruthy();
  });

  it("has a round back button but no hamburger in the header", async () => {
    mockClient.get.mockResolvedValue({ items: [n("1")], nextCursor: null });
    await mount();
    await screen.findByText("New follower");
    expect(screen.getByLabelText("Back")).toBeTruthy();
    expect(screen.queryByLabelText("Open navigation menu")).toBeNull();
  });

  it("groups rows by day under headers", async () => {
    const now = Date.now();
    mockClient.get.mockResolvedValue({
      items: [
        n("1", { createdAt: new Date(now - 60_000).toISOString() }),
        n("2", { title: "Old one", createdAt: new Date(now - 40 * 86_400_000).toISOString(), read: true }),
      ],
      nextCursor: null,
    });
    await mount();
    expect(await screen.findByText("TODAY")).toBeTruthy();
    expect(screen.getByText("EARLIER")).toBeTruthy();
  });

  it("filters to unread on the server and shows the unread empty state", async () => {
    mockClient.get.mockResolvedValue({ items: [n("1"), n("2", { read: true })], nextCursor: null });
    await mount();
    await screen.findAllByText("New follower");
    mockClient.get.mockResolvedValue({ items: [], nextCursor: null });
    await fireEvent.press(screen.getByTestId("filter-unread"));
    await waitFor(() =>
      expect(mockClient.get).toHaveBeenLastCalledWith(
        "/api/v1/notifications?size=20&unreadOnly=true",
        { authenticated: true },
      ),
    );
    expect(await screen.findByText("No unread notifications")).toBeTruthy();
    mockClient.get.mockResolvedValue({ items: [n("1")], nextCursor: null });
    await fireEvent.press(screen.getByText("Show all"));
    await waitFor(() =>
      expect(mockClient.get).toHaveBeenLastCalledWith("/api/v1/notifications?size=20", { authenticated: true }),
    );
    expect(await screen.findByText("New follower")).toBeTruthy();
  });

  it("long-press offers mark as read, which clears the unread dot", async () => {
    mockClient.get.mockResolvedValue({ items: [n("1", { targetType: null, targetId: null })], nextCursor: null });
    mockClient.post.mockResolvedValue(undefined);
    await mount();
    await screen.findByText("New follower");
    await fireEvent(screen.getByTestId("notification-1"), "longPress");
    await fireEvent.press(await screen.findByLabelText("Mark as read"));
    expect(mockClient.post).toHaveBeenCalledWith("/api/v1/notifications/1/read", {}, { authenticated: true });
    expect(jest.mocked(router.push)).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryAllByTestId("unread-dot")).toHaveLength(0));
  });

  it("hides the mark-all-read button once nothing is unread", async () => {
    mockClient.get.mockResolvedValue({ items: [n("1", { read: true })], nextCursor: null });
    await mount();
    await screen.findByText("New follower");
    expect(screen.queryByLabelText("Mark all notifications as read")).toBeNull();
  });
});
