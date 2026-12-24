/**
 * useReduceMotion — the system "Reduce Motion" setting (iOS) / "Remove
 * animations" (Android), live. When it is on, sheets fade instead of
 * sliding, drawers appear without travelling and skeletons stop pulsing.
 *
 * One AccessibilityInfo subscription is shared by every caller.
 */
import { useSyncExternalStore } from "react";
import { AccessibilityInfo } from "react-native";

let current = false;
let started = false;
const listeners = new Set<(value: boolean) => void>();

function set(value: boolean) {
  if (value === current) return;
  current = value;
  listeners.forEach((listener) => listener(value));
}

function start() {
  if (started) return;
  started = true;
  AccessibilityInfo.isReduceMotionEnabled?.()
    .then(set)
    .catch(() => {});
  AccessibilityInfo.addEventListener?.("reduceMotionChanged", set);
}

/** Current value without subscribing (for one-off animation decisions). */
export function isReduceMotionOn(): boolean {
  start();
  return current;
}

function subscribe(listener: (value: boolean) => void): () => void {
  start();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useReduceMotion(): boolean {
  return useSyncExternalStore(subscribe, isReduceMotionOn, () => false);
}

/** Duration to use for travel (slide/translate) animations. */
export function motionDuration(ms: number, reduce: boolean): number {
  return reduce ? 0 : ms;
}
