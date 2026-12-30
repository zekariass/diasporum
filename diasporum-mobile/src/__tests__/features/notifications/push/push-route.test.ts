/** Tapping a push opens what it's about, like the in-app Notifications list. */
import { NOTIFICATIONS_ROUTE, pushData, pushRoute } from "@/features/notifications/push/push-route";

describe("pushData", () => {
  it("keeps the string fields the backend sends and drops anything else", () => {
    expect(
      pushData({ notificationId: "n1", type: "COMMENT", targetType: "FEED_POST", targetId: "p1", extra: 3 }),
    ).toEqual({ notificationId: "n1", type: "COMMENT", targetType: "FEED_POST", targetId: "p1" });
    expect(pushData({ notificationId: 5, type: "", targetType: null })).toEqual({
      notificationId: null,
      type: null,
      targetType: null,
      targetId: null,
    });
    expect(pushData(undefined).type).toBeNull();
  });
});

describe("pushRoute", () => {
  it("routes like the inbox", () => {
    expect(pushRoute(pushData({ type: "COMMENT", targetType: "FEED_POST", targetId: "p1" }))).toBe(
      "/(app)/posts/p1",
    );
    expect(pushRoute(pushData({ type: "DM_MESSAGE", targetType: "CONVERSATION", targetId: "c1" }))).toBe(
      "/(app)/messages/c1",
    );
  });

  it("falls back to Notifications when there is nowhere to go", () => {
    expect(pushRoute(pushData({}))).toBe(NOTIFICATIONS_ROUTE);
    expect(pushRoute(pushData({ type: "MODERATION", targetType: "FEED_POST", targetId: "p1" }))).toBe(
      NOTIFICATIONS_ROUTE,
    );
    expect(pushRoute(pushData({ type: "X", targetType: "UNKNOWN", targetId: "1" }))).toBe(NOTIFICATIONS_ROUTE);
  });
});
