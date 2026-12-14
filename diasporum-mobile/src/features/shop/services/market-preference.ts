/**
 * The marketplace country the buyer chose to shop in. A device preference stored the same way as the
 * other local preferences (SecureStore, best-effort); the server-side profile is unaffected, so with
 * no choice the profile's country is used when it is an open market.
 */
import * as SecureStore from "expo-secure-store";

const KEY = "dsp_shop_market";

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

export function setChosenMarket(countryId: string | null) {
  touched = true;
  publish(countryId);
  void (async () => {
    try {
      if (countryId) await SecureStore.setItemAsync(KEY, countryId);
      else await SecureStore.deleteItemAsync(KEY);
    } catch {
      // Not persisting only means starting on the default market next time.
    }
  })();
}

export function getChosenMarket(): string | null {
  return chosen;
}

export function subscribeChosenMarket(listener: () => void) {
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
export function resetChosenMarketForTests() {
  chosen = null;
  touched = false;
  loading = false;
  listeners.clear();
}
