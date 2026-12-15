/**
 * The community the buyer chose to browse the Shop by, remembered per country (the community picker
 * follows the country picker, so a choice only means something for the country it was made in). A
 * device preference stored like the market choice (SecureStore, best-effort, one small key per
 * country). `ALL_COMMUNITIES` records an explicit "All communities"; no value for a country means the
 * buyer never chose there, so that country's default applies.
 */
import * as SecureStore from "expo-secure-store";

const KEY_PREFIX = "dsp_shop_community_";

/** Stored when the buyer picks "All communities" on purpose (so the default stops applying). */
export const ALL_COMMUNITIES = "__all__";

/** Country id → community id or `ALL_COMMUNITIES`. Replaced, never mutated, so it works as a snapshot. */
let chosen: Readonly<Record<string, string>> = {};
const touched = new Set<string>();
const loading = new Set<string>();
const listeners = new Set<() => void>();

const keyFor = (countryId: string) => `${KEY_PREFIX}${countryId}`;

function publish(next: Readonly<Record<string, string>>) {
  chosen = next;
  listeners.forEach((listener) => listener());
}

/** Reads the stored choice for a country once. A choice made while reading wins over the stored one. */
export function loadChosenCommunity(countryId: string) {
  if (loading.has(countryId)) return;
  loading.add(countryId);
  void (async () => {
    try {
      const stored = await SecureStore.getItemAsync(keyFor(countryId));
      if (stored && !touched.has(countryId)) publish({ ...chosen, [countryId]: stored });
    } catch {
      // Reading the preference is a convenience; it must never break the shop.
    }
  })();
}

/** A community id, `ALL_COMMUNITIES`, or null to forget the choice and go back to the default. */
export function setChosenCommunity(countryId: string, value: string | null) {
  touched.add(countryId);
  const next = { ...chosen };
  if (value) next[countryId] = value;
  else delete next[countryId];
  publish(next);
  void (async () => {
    try {
      if (value) await SecureStore.setItemAsync(keyFor(countryId), value);
      else await SecureStore.deleteItemAsync(keyFor(countryId));
    } catch {
      // Not persisting only means starting on the default community next time.
    }
  })();
}

export function getChosenCommunities(): Readonly<Record<string, string>> {
  return chosen;
}

export function subscribeChosenCommunity(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Test seam: forget the in-memory choices and loaded state. */
export function resetChosenCommunityForTests() {
  chosen = {};
  touched.clear();
  loading.clear();
  listeners.clear();
}
