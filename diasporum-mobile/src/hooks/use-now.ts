/**
 * useNow — the current time, refreshed once a minute (and when the app comes
 * back to the foreground) so relative labels like "5m" keep counting up.
 *
 * Pass the value into the formatter (`timeAgo(iso, now)`): without it a row
 * computes its label once and the React Compiler keeps that result for as
 * long as the row's props stay the same, so the label freezes.
 *
 * All subscribers share one timer, started by the first and stopped by the last.
 */
import { useSyncExternalStore } from "react";
import { AppState, type NativeEventSubscription } from "react-native";

const TICK_MS = 60_000;

let now = Date.now();
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | null = null;
let appState: NativeEventSubscription | null = null;

function emit() {
  now = Date.now();
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (listeners.size === 1) {
    // Catch up straight away: the shared value may be stale since the last
    // subscriber left.
    now = Date.now();
    timer = setInterval(emit, TICK_MS);
    appState = AppState.addEventListener("change", (s) => {
      if (s === "active") emit();
    });
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      if (timer) clearInterval(timer);
      timer = null;
      appState?.remove();
      appState = null;
    }
  };
}

function getSnapshot() {
  return now;
}

export function useNow(): number {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
