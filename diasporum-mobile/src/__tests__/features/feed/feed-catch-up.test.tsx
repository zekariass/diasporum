/**
 * Home feed catch-up (FEATURE_FLAGS.feedCatchUp): where the "You're all caught
 * up" divider goes, the stored last visit per user and feed, the newer-posts
 * check behind the "↑ N new posts" pill, and the pill and divider themselves.
 */
import React from "react";
import { AppState, type AppStateStatus } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react-native";

import { clearDeviceUserData } from "@/core/auth/device-user-data";
import { FEATURE_FLAGS } from "@/core/config/feature-flags";
import { CaughtUpDivider, NewPostsPill } from "@/features/feed/components/feed-catch-up";
import { NEWER_POLL_MS, useFeedCatchUp } from "@/features/feed/hooks/use-feed-catch-up";
import type { FeedItem } from "@/features/feed/types/feed-types";
import { caughtUpIndex, readLastVisit, writeLastVisit } from "@/features/feed/utils/feed-last-visit";

jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
jest.mock("@/shared/components/social/avatar", () => ({ Avatar: () => null }));
// Home is always focused in these tests.
jest.mock("expo-router", () => ({
  useFocusEffect: (effect: () => void | (() => void)) => {
    const { useEffect: useMountEffect } = jest.requireActual("react");
    useMountEffect(effect, [effect]);
  },
}));

const at = (min: number) => new Date(Date.UTC(2026, 11, 30, 12, min)).toISOString();
const post = (id: string, min: number, author: string | null = `u-${id}`) =>
  ({
    itemId: `FEED_POST:${id}`,
    sourceId: id,
    publishedAt: at(min),
    author: author ? { id: author, displayName: author, username: author, avatarMediaId: null } : null,
  }) as unknown as FeedItem;

// AppState: capture listeners so tests can move the app to the background.
let appListeners: ((s: AppStateStatus) => void)[] = [];
function setAppState(next: AppStateStatus) {
  Object.defineProperty(AppState, "currentState", { value: next, configurable: true });
  [...appListeners].forEach((l) => l(next));
}

beforeEach(async () => {
  jest.useRealTimers();
  await AsyncStorage.clear();
  appListeners = [];
  Object.defineProperty(AppState, "currentState", { value: "active", configurable: true });
  jest.spyOn(AppState, "addEventListener").mockImplementation((_type, listener) => {
    appListeners.push(listener as (s: AppStateStatus) => void);
    return {
      remove: () => {
        appListeners = appListeners.filter((l) => l !== listener);
      },
    } as ReturnType<typeof AppState.addEventListener>;
  });
});

afterEach(() => jest.restoreAllMocks());

describe("feature flag", () => {
  it("ships off", () => {
    expect(FEATURE_FLAGS.feedCatchUp).toBe(false);
  });
});

describe("caughtUpIndex", () => {
  const items = [post("a", 30), post("b", 20), post("c", 10)];

  it("is the first post already there on the last visit", () => {
    expect(caughtUpIndex(items, at(25))).toBe(1);
    expect(caughtUpIndex(items, at(20))).toBe(1);
    expect(caughtUpIndex(items, at(15))).toBe(2);
  });

  it("is -1 when nothing is new, everything is new, or on a first visit", () => {
    expect(caughtUpIndex(items, at(40))).toBe(-1);
    expect(caughtUpIndex(items, at(5))).toBe(-1);
    expect(caughtUpIndex(items, null)).toBe(-1);
    expect(caughtUpIndex(items, "not a date")).toBe(-1);
    expect(caughtUpIndex([], at(25))).toBe(-1);
  });
});

describe("last visit storage", () => {
  it("is kept per user and feed, and removed on sign-out", async () => {
    await writeLastVisit("me", "LATEST:k1", at(10));
    expect(await readLastVisit("me", "LATEST:k1")).toBe(at(10));
    expect(await readLastVisit("me", "FOLLOWING")).toBeNull();
    expect(await readLastVisit("someone-else", "LATEST:k1")).toBeNull();

    await clearDeviceUserData();
    expect(await readLastVisit("me", "LATEST:k1")).toBeNull();
  });
});

describe("useFeedCatchUp", () => {
  async function setup(initial: { enabled?: boolean; feedKey?: string; peek?: jest.Mock } = {}) {
    const peek = initial.peek ?? jest.fn().mockResolvedValue([]);
    const hook = await renderHook(
      (props: { enabled: boolean; feedKey: string }) =>
        useFeedCatchUp({
          enabled: props.enabled,
          userId: "me",
          feedKey: props.feedKey,
          hasItems: true,
          peekNewer: peek,
        }),
      { initialProps: { enabled: initial.enabled ?? true, feedKey: initial.feedKey ?? "LATEST:k1" } },
    );
    return { ...hook, peek };
  }

  it("uses the stored last visit and saves a new one on leaving", async () => {
    await writeLastVisit("me", "LATEST:k1", at(10));
    const { result, unmount } = await setup();
    await waitFor(() => expect(result.current.since).toBe(at(10)));

    await act(async () => setAppState("background"));
    const left = await readLastVisit("me", "LATEST:k1");
    expect(left).not.toBe(at(10));
    // A quick app switch keeps this visit's divider.
    await act(async () => setAppState("active"));
    expect(result.current.since).toBe(at(10));

    await unmount();
    await waitFor(async () =>
      expect(Date.parse((await readLastVisit("me", "LATEST:k1")) ?? "")).toBeGreaterThanOrEqual(
        Date.parse(left ?? ""),
      ),
    );
  });

  it("starts a new visit after a real break away", async () => {
    await writeLastVisit("me", "LATEST:k1", at(10));
    const now = jest.spyOn(Date, "now");
    const { result } = await setup();
    await waitFor(() => expect(result.current.since).toBe(at(10)));

    now.mockReturnValue(Date.parse(at(40)));
    await act(async () => setAppState("background"));
    now.mockReturnValue(Date.parse(at(50)));
    await act(async () => setAppState("active"));
    expect(result.current.since).toBe(at(40));
  });

  it("never shows one feed's divider on another", async () => {
    await writeLastVisit("me", "LATEST:k1", at(10));
    const { result, rerender } = await setup();
    await waitFor(() => expect(result.current.since).toBe(at(10)));
    await rerender({ enabled: true, feedKey: "FOLLOWING" });
    expect(result.current.since).toBeNull();
  });

  it("does nothing while off", async () => {
    await writeLastVisit("me", "LATEST:k1", at(10));
    const { result, peek } = await setup({ enabled: false });
    await act(async () => setAppState("active"));
    expect(result.current.since).toBeNull();
    expect(result.current.newer).toEqual([]);
    expect(peek).not.toHaveBeenCalled();
  });

  it("checks for newer posts on return and on a timer, and clears them", async () => {
    const peek = jest.fn().mockResolvedValue([post("n1", 50)]);
    const { result } = await setup({ peek });

    await act(async () => setAppState("active"));
    await waitFor(() => expect(result.current.newer.map((p) => p.sourceId)).toEqual(["n1"]));

    await act(async () => result.current.clearNewer());
    expect(result.current.newer).toEqual([]);
    expect(peek).toHaveBeenCalledTimes(1);
  });

  it("polls every 90 seconds only while the app is in front", async () => {
    jest.useFakeTimers();
    const peek = jest.fn().mockResolvedValue([]);
    await setup({ peek });
    await act(async () => {
      jest.advanceTimersByTime(NEWER_POLL_MS);
    });
    expect(peek).toHaveBeenCalledTimes(1);
    Object.defineProperty(AppState, "currentState", { value: "background", configurable: true });
    await act(async () => {
      jest.advanceTimersByTime(NEWER_POLL_MS);
    });
    expect(peek).toHaveBeenCalledTimes(1);
  });
});

describe("NewPostsPill", () => {
  it("counts the new posts, shows up to three authors and opens them", async () => {
    const onPress = jest.fn();
    const posts = [post("a", 5), post("b", 4), post("c", 3, "u-a"), post("d", 2)];
    await render(<NewPostsPill posts={posts} onPress={onPress} />);
    expect(screen.getByText("4 new posts")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("4 new posts"));
    expect(onPress).toHaveBeenCalled();
  });

  it("says one post, caps a full page at 20+, and hides when empty", async () => {
    const { rerender } = await render(<NewPostsPill posts={[post("a", 5)]} onPress={jest.fn()} />);
    expect(screen.getByText("1 new post")).toBeTruthy();
    const many = Array.from({ length: 20 }, (_, i) => post(`p${i}`, 30 - i));
    await rerender(<NewPostsPill posts={many} onPress={jest.fn()} />);
    expect(screen.getByText("20+ new posts")).toBeTruthy();
    await rerender(<NewPostsPill posts={[]} onPress={jest.fn()} />);
    expect(screen.queryByText(/new post/)).toBeNull();
  });
});

describe("CaughtUpDivider", () => {
  it("tells the reader the posts below were already here", async () => {
    await render(<CaughtUpDivider />);
    expect(screen.getByText("You're all caught up")).toBeTruthy();
    expect(screen.getByText("Everything below was already here on your last visit.")).toBeTruthy();
  });
});
