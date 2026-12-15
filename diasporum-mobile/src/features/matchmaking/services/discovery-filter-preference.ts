/**
 * The country and community discovery is narrowed to, remembered on this
 * device per member. Best effort: failing to read or write it only means
 * starting from "everyone" next time.
 */
import * as SecureStore from "expo-secure-store";
import type { DiscoveryFilter } from "../types/matchmaking-types";

const keyFor = (userId: string) => `dsp_dating_filter.${userId}`;
const text = (value: unknown) =>
  typeof value === "string" && value.length <= 80 ? value : null;

export async function loadDiscoveryFilter(
  userId: string | null,
): Promise<DiscoveryFilter> {
  if (!userId) return {};
  try {
    const raw = await SecureStore.getItemAsync(keyFor(userId));
    const stored = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
    return {
      countryId: text(stored.countryId),
      communityId: text(stored.communityId),
    };
  } catch {
    return {};
  }
}

export async function saveDiscoveryFilter(
  userId: string | null,
  filter: DiscoveryFilter,
): Promise<void> {
  if (!userId) return;
  try {
    if (filter.countryId || filter.communityId)
      await SecureStore.setItemAsync(keyFor(userId), JSON.stringify(filter));
    else await SecureStore.deleteItemAsync(keyFor(userId));
  } catch {
    // Not persisting is fine.
  }
}
