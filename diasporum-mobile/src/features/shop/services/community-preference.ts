/**
 * The community the buyer chose to browse the Shop by. A device preference stored like the market
 * choice (SecureStore, best-effort). `ALL_COMMUNITIES` records an explicit "All communities"; no value
 * at all means the buyer never chose, so the default (their home community) applies.
 */
import * as SecureStore from "expo-secure-store";

const KEY = "dsp_shop_community";

/** Stored when the buyer picks "All communities" on purpose (so the home default stops applying). */
export const ALL_COMMUNITIES = "__all__";

let chosen: string | null = null;
let touched = false;
let loading = false;
const listeners = new Set<() => void>();

function publish(next: string | null) {
  if (next === chosen) return;
  chosen = next;
  listeners.forEach((listener) => listener());
}

async function load() {
  try {
    const stored = await SecureStore.getItemAsync(KEY);
    // A choice made while loading wins over the stored one.
    if (!touched) publish(stored || null);
  } catch {
    // Reading the preference is a convenience; it must never break the shop.
  }
}

/** A community id, `ALL_COMMUNITIES`, or null to forget the choice and go back to the default. */
export function setChosenCommunity(value: string | null) {
  touched = true;
  publish(value);
  void (async () => {
    try {
      if (value) await SecureStore.setItemAsync(KEY, value);
      else await SecureStore.deleteItemAsync(KEY);
    } catch {
      // Not persisting only means starting on the default community next time.
    }
  })();
}

export function getChosenCommunity(): string | null {
  return chosen;
}

export function subscribeChosenCommunity(listener: () => void) {
  listeners.add(listener);
  if (!loading) {
    loading = true;
    void load();
  }
  return () => {
    listeners.delete(listener);
  };
}

/** Test seam: forget the in-memory choice and loaded state. */
export function resetChosenCommunityForTests() {
  chosen = null;
  touched = false;
  loading = false;
  listeners.clear();
}
