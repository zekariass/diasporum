/**
 * PresenceBadge — the small dark translucent pill shown on profile cards when
 * the backend supplies presence for the viewer: a green dot + "Online" while
 * the member is tracked online, otherwise a relative last-active label such as
 * "2h ago". Online status is never inferred from a timestamp — a stale
 * `lastActiveAt` alone only produces the last-active label. When neither field
 * is supplied the badge renders nothing at all.
 */

import React from "react";
import { StyleSheet, View } from "react-native";
import { ThemedText } from "@/components/themed-text";
import { useTheme } from '@/hooks/use-theme';
import { blackAlpha, StaticColors } from '@/constants/theme';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** Humanised "n ago" for a supported last-active timestamp. */
export function lastActiveLabel(iso: string, now = Date.now()): string | null {
  const at = new Date(iso).getTime();
  if (Number.isNaN(at)) return null;
  const delta = now - at;
  if (delta < 0) return null;
  if (delta < HOUR) {
    const minutes = Math.max(1, Math.round(delta / MINUTE));
    return `${minutes}m ago`;
  }
  if (delta < DAY) return `${Math.round(delta / HOUR)}h ago`;
  if (delta < 7 * DAY) return `${Math.round(delta / DAY)}d ago`;
  return `${Math.round(delta / (7 * DAY))}w ago`;
}

export function PresenceBadge({
  online,
  lastActiveAt,
}: {
  /** Realtime-confirmed online state — never derived from timestamps. */
  online?: boolean;
  /** ISO timestamp; shown as a relative last-active label when supported. */
  lastActiveAt?: string | null;
}) {
  const theme = useTheme();
  if (!online && !lastActiveAt) return null;
  const label = online ? "Online" : lastActiveLabel(lastActiveAt!);
  if (!label) return null;
  return (
    <View
      style={styles.badge}
      accessibilityLabel={
        online ? "Online now" : `Last active ${label}`
      }
    >
      <View
        style={[styles.dot, { backgroundColor: online ? theme.success : theme.textMuted }]}
      />
      <ThemedText style={styles.label}>{label}</ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 5,
    backgroundColor: blackAlpha(0.55),
  },
  dot: { width: 7, height: 7, borderRadius: 4 },
  label: { color: StaticColors.white, fontSize: 11, fontWeight: "700" },
});
