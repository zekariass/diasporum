/**
 * Home's catch-up aids for the time-ordered feeds (Latest, Following), behind
 * FEATURE_FLAGS.feedCatchUp:
 *
 * - `since`: when the user last left this feed. The screen puts a "You're all
 *   caught up" divider above the first post that was already there then.
 * - `newer`: posts published since the newest one on screen, checked when the
 *   app comes back to the foreground and every 90 s while Home is open. The
 *   screen shows them as a "↑ N new posts" pill.
 *
 * The last visit is saved when the user leaves the feed (app to background,
 * another feed, or Home unmounts), so "since" means "since you were last
 * here", not "since you opened the app".
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import { useFocusEffect } from "expo-router";

import type { FeedItem } from "../types/feed-types";
import { readLastVisit, writeLastVisit } from "../utils/feed-last-visit";

const NONE: FeedItem[] = [];

/** How often Home checks for newer posts while it is on screen. */
export const NEWER_POLL_MS = 90_000;
/** A shorter trip away keeps the same divider (a quick app switch). */
const NEW_VISIT_AFTER_MS = 5 * 60_000;

export function useFeedCatchUp({
  enabled,
  userId,
  feedKey,
  hasItems,
  peekNewer,
}: {
  enabled: boolean;
  userId: string | null;
  /** Which feed: mode plus community, e.g. "LATEST:<communityId>". */
  feedKey: string;
  hasItems: boolean;
  peekNewer: () => Promise<FeedItem[]>;
}) {
  // Both are tagged with their feed, so switching feeds never shows the
  // previous feed's divider or pill.
  const [visit, setVisit] = useState<{ key: string; at: string | null } | null>(null);
  const [found, setFound] = useState<{ key: string; items: FeedItem[] } | null>(null);
  const active = enabled && userId != null;

  // Start of a visit: the stored time becomes this visit's divider; leaving
  // the feed stores the time it was left.
  useEffect(() => {
    if (!active || !userId) return;
    let cancelled = false;
    void readLastVisit(userId, feedKey).then((at) => {
      if (!cancelled) setVisit({ key: feedKey, at });
    });
    let leftAt: number | null = null;
    const sub = AppState.addEventListener("change", (next) => {
      if (next === "background") {
        leftAt = Date.now();
        void writeLastVisit(userId, feedKey, new Date(leftAt).toISOString());
      } else if (next === "active" && leftAt != null) {
        // Back after a real break: that break is the new "last visit".
        if (Date.now() - leftAt >= NEW_VISIT_AFTER_MS) {
          setVisit({ key: feedKey, at: new Date(leftAt).toISOString() });
        }
        leftAt = null;
      }
    });
    return () => {
      cancelled = true;
      sub.remove();
      void writeLastVisit(userId, feedKey, new Date().toISOString());
    };
  }, [active, userId, feedKey]);

  // Newer-posts check: on return to the foreground, and on a timer while Home
  // is focused. One check at a time.
  const peekRef = useRef({ peekNewer, feedKey });
  useEffect(() => {
    peekRef.current = { peekNewer, feedKey };
  }, [peekNewer, feedKey]);
  const checking = useRef(false);
  const check = useCallback(async () => {
    if (checking.current) return;
    checking.current = true;
    try {
      const { peekNewer: peek, feedKey: key } = peekRef.current;
      const items = await peek();
      // A feed switch during the check makes its answer stale.
      if (key !== peekRef.current.feedKey) return;
      setFound((prev) =>
        items.length === 0 && (prev?.items.length ?? 0) === 0 ? prev : { key, items },
      );
    } finally {
      checking.current = false;
    }
  }, []);

  const canCheck = active && hasItems;
  useFocusEffect(
    useCallback(() => {
      if (!canCheck) return;
      const timer = setInterval(() => {
        if (AppState.currentState === "active") void check();
      }, NEWER_POLL_MS);
      const sub = AppState.addEventListener("change", (next) => {
        if (next === "active") void check();
      });
      return () => {
        clearInterval(timer);
        sub.remove();
      };
    }, [canCheck, check]),
  );

  /** The pill was used or the feed reloaded: the newer posts are on screen. */
  const clearNewer = useCallback(() => setFound(null), []);

  return {
    since: active && visit?.key === feedKey ? visit.at : null,
    newer: active && found?.key === feedKey ? found.items : NONE,
    clearNewer,
    check,
  };
}
