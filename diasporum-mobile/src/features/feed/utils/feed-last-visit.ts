/**
 * When the user last left a Home feed, kept on the phone per user and per
 * feed (mode + community). Drives the "You're all caught up" divider. Signing
 * out removes it (core/auth/device-user-data). Storage failures never break
 * the feed: no stored time just means no divider.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";

import { FEED_LAST_VISIT_PREFIX } from "@/core/auth/device-user-data";

const keyOf = (userId: string, feedKey: string) =>
  `${FEED_LAST_VISIT_PREFIX}${userId}:${feedKey}`;

/** ISO time of the last visit, or null on a first visit. */
export async function readLastVisit(userId: string, feedKey: string): Promise<string | null> {
  try {
    const value = await AsyncStorage.getItem(keyOf(userId, feedKey));
    return value && !Number.isNaN(Date.parse(value)) ? value : null;
  } catch {
    return null;
  }
}

export async function writeLastVisit(userId: string, feedKey: string, at: string): Promise<void> {
  try {
    await AsyncStorage.setItem(keyOf(userId, feedKey), at);
  } catch {
    /* best effort */
  }
}

/**
 * Index of the first item that was already there on the last visit, when at
 * least one newer item sits above it; otherwise -1 (no divider). Items are
 * newest first, as Latest and Following list them.
 */
export function caughtUpIndex(
  items: readonly { publishedAt: string }[],
  since: string | null,
): number {
  if (!since) return -1;
  const cutoff = Date.parse(since);
  if (Number.isNaN(cutoff)) return -1;
  const index = items.findIndex((i) => Date.parse(i.publishedAt) <= cutoff);
  return index > 0 ? index : -1;
}
