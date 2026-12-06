/**
 * Avatar — profile picture with a coloured two-initial fallback (Figma "Avatar").
 * Circular for people; `shape="rounded"` for communities and advertisers.
 * Spec: docs/design/social/SOCIAL_COMPONENT_GUIDELINES.md §1.
 *
 * - `userId` resolves other users' photos via the block-checked avatar endpoint.
 * - `badge="follow"` renders the Threads-style "+" follow affordance; it is a
 *   separate button with its own accessibility label.
 * - `ring` adds a background-coloured ring (facepiles).
 */
import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import Animated, { ZoomOut, useReducedMotion } from "react-native-reanimated";

import { ThemedText } from "@/components/themed-text";
import { MediaImage } from "@/features/feed/components/media-image";
import { useTheme } from "@/hooks/use-theme";
import { BorderRadius } from "@/shared/theme/spacing";
import { accentFor, twoInitials } from "@/shared/utils/identity-accent";

export interface AvatarProps {
  name?: string | null;
  /** Shown instead of the name's initials, e.g. a community's country codes. */
  letters?: string | null;
  mediaId?: string | null;
  /** Profile owner — required for other users' photos (owner URLs 403). */
  userId?: string | null;
  size?: number;
  badge?: "follow" | null;
  onBadgePress?: () => void;
  /** Accessibility label for the badge, e.g. "Follow Selam Tadesse". */
  badgeLabel?: string;
  ring?: boolean;
  /**
   * Keep a stable wrapper so the badge can appear/disappear without
   * remounting the photo (set on rows where the badge may toggle).
   */
  badgeSlot?: boolean;
  shape?: "circle" | "rounded";
}

const BADGE = 18;

export function Avatar({
  name,
  letters,
  mediaId,
  userId,
  size = 40,
  badge = null,
  onBadgePress,
  badgeLabel,
  ring = false,
  badgeSlot = false,
  shape: kind = "circle",
}: AvatarProps) {
  const theme = useTheme();
  const reduceMotion = useReducedMotion();
  const radius = kind === "rounded" ? (size >= 40 ? BorderRadius.md : BorderRadius.sm) : size / 2;
  const shape = { width: size, height: size, borderRadius: radius };
  const accent = accentFor(theme, userId ?? name);
  const ringStyle = ring
    ? { borderWidth: 2, borderColor: theme.background }
    : null;

  const disc = mediaId ? (
    <View
      style={[shape, styles.clip, { backgroundColor: theme.mediaPlaceholder }, ringStyle]}
    >
      <MediaImage
        mediaId={mediaId}
        userId={userId ?? undefined}
        style={{ ...shape, aspectRatio: 1 }}
      />
    </View>
  ) : (
    <View
      style={[
        styles.fallback,
        shape,
        { backgroundColor: accent.bg },
        ringStyle,
      ]}
    >
      <ThemedText
        style={[
          styles.initial,
          {
            color: accent.fg,
            // Longer than two initials needs smaller type to stay inside the shape.
            fontSize: Math.round(size * (letters && letters.length > 2 ? 0.27 : 0.375)),
            lineHeight: Math.round(size * 0.5),
          },
        ]}
        allowFontScaling={false}
        numberOfLines={1}
      >
        {letters || twoInitials(name)}
      </ThemedText>
    </View>
  );

  if (badge !== "follow" && !badgeSlot) return disc;

  return (
    <View style={{ width: size, height: size }}>
      {disc}
      {badge === "follow" ? (
        <Animated.View
          style={styles.badgeHost}
          exiting={reduceMotion ? undefined : ZoomOut.duration(160)}
        >
          <Pressable
            onPress={onBadgePress}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel={badgeLabel ?? "Follow"}
            style={({ pressed }) => [
              styles.badge,
              {
                backgroundColor: theme.text,
                borderColor: theme.background,
              },
              pressed && styles.pressed,
            ]}
            testID="avatar-follow-badge"
          >
            <Ionicons name="add" size={12} color={theme.background} />
          </Pressable>
        </Animated.View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  clip: { overflow: "hidden" },
  fallback: { alignItems: "center", justifyContent: "center" },
  initial: { fontWeight: "600" },
  badgeHost: { position: "absolute", right: -2, bottom: -2 },
  badge: {
    width: BADGE,
    height: BADGE,
    borderRadius: BADGE / 2,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  pressed: { opacity: 0.6 },
});
