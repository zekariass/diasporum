/**
 * Personal data a feature caches on the phone for the signed-in user, removed
 * when they sign out so the next person on the device can't reach it. Each
 * feature stores it under a prefix listed here.
 *
 * Not listed on purpose: work the user has not finished sending, such as ticket
 * scans taken offline. Those are encrypted and must survive a sign-out.
 */

import AsyncStorage from "@react-native-async-storage/async-storage";

export const TICKET_WALLET_PREFIX = "diasporum:ticket-wallet:";
/** When the user last left each Home feed (feed catch-up divider). */
export const FEED_LAST_VISIT_PREFIX = "diasporum:feed-last-visit:";
/** A shared link waiting to be opened (core/linking/pending-link). */
const PENDING_LINK_PREFIX = "diasporum:pending-link";

const PREFIXES = [TICKET_WALLET_PREFIX, FEED_LAST_VISIT_PREFIX, PENDING_LINK_PREFIX];

/** Best effort: a storage failure never blocks signing out. */
export async function clearDeviceUserData(): Promise<void> {
  try {
    const keys = await AsyncStorage.getAllKeys();
    const mine = keys.filter((k) => PREFIXES.some((p) => k.startsWith(p)));
    if (mine.length > 0) await AsyncStorage.multiRemove(mine);
  } catch {
    /* best effort */
  }
}
