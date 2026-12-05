/**
 * Whether Home shows every joined community at once instead of the one being
 * viewed. A device preference: the server's active community is unaffected, so
 * composing and the other tabs still use it.
 */
import * as SecureStore from "expo-secure-store";

const KEY = "dsp_feed_all_communities";

let viewingAll = false;
let touched = false;
const listeners = new Set<() => void>();

function publish(next: boolean) {
  if (next === viewingAll) return;
  viewingAll = next;
  listeners.forEach((listener) => listener());
}

async function load() {
  try {
    const stored = await SecureStore.getItemAsync(KEY);
    // A choice made while loading wins over the stored one.
    if (!touched) publish(stored === "1");
  } catch {
    // Preference is a convenience; failing to read it must never break the UI.
  }
}

async function save(next: boolean) {
  try {
    await SecureStore.setItemAsync(KEY, next ? "1" : "0");
  } catch {
    // Same: not persisting only means starting on one community next time.
  }
}

export function setViewingAll(next: boolean) {
  touched = true;
  if (next === viewingAll) return;
  publish(next);
  void save(next);
}

export function getViewingAll() {
  return viewingAll;
}

let loading = false;

export function subscribeViewingAll(listener: () => void) {
  listeners.add(listener);
  if (!loading) {
    loading = true;
    void load();
  }
  return () => {
    listeners.delete(listener);
  };
}
