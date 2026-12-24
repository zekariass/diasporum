/**
 * Haptic feedback, kept deliberately small and quiet:
 *  - selection — picking an option, switching a tab or community, toggling save
 *  - light     — a lightweight positive action (like, join, vote, create)
 *  - success / error — the outcome of a submitted action
 *
 * Fire-and-forget: never awaited, never throws (no-op on web and wherever
 * the native module is unavailable, e.g. unit tests).
 */
import { Platform } from "react-native";
import * as Haptics from "expo-haptics";

const enabled = Platform.OS === "ios" || Platform.OS === "android";

function run(effect: () => Promise<void>): void {
  if (!enabled) return;
  try {
    void effect().catch(() => {});
  } catch {
    // Native module missing — haptics are a nicety, never a failure.
  }
}

export const haptic = {
  selection: () => run(() => Haptics.selectionAsync()),
  light: () => run(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)),
  success: () =>
    run(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)),
  error: () =>
    run(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)),
} as const;
