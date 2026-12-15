/**
 * The community the Discover list is narrowed to, remembered on this device
 * (like the Shop's community choice). No value means "All my communities" —
 * everything the backend lets this viewer see: events of every community they
 * belong to plus the ones open to their country. Best effort: failing to read or
 * write the preference only means starting from "All" next time.
 */
import * as SecureStore from "expo-secure-store";

const KEY = "dsp_events_community";

export async function loadEventsCommunity(): Promise<string | null> {
  try {
    return (await SecureStore.getItemAsync(KEY)) || null;
  } catch {
    return null;
  }
}

export async function saveEventsCommunity(communityId: string | null): Promise<void> {
  try {
    if (communityId) await SecureStore.setItemAsync(KEY, communityId);
    else await SecureStore.deleteItemAsync(KEY);
  } catch {
    // Not persisting is fine.
  }
}
