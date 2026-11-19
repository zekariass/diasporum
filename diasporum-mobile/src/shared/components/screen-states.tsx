/**
 * Shared list-screen states for the social surfaces (people, messages,
 * notifications, profiles): a pulsing row skeleton, a centred icon + copy
 * state with an optional action (empty / error / retry), and a count badge.
 * Everything is themed via useTheme / Spacing / BrandColors.
 */

import React, { useEffect, useState, type ComponentProps } from "react";
import {
  Animated,
  Pressable,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { BrandColors } from "@/shared/theme/colors";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";

type IconName = ComponentProps<typeof Ionicons>["name"];

/** Looping opacity pulse for skeleton placeholders. */
export function usePulse(): Animated.Value {
  const [pulse] = useState(() => new Animated.Value(1));
  useEffect(() => {
    const animation = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 0.45, duration: 650, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 1, duration: 650, useNativeDriver: true }),
      ]),
    );
    animation.start();
    return () => animation.stop();
  }, [pulse]);
  return pulse;
}

/** Avatar + text-line row skeleton, optionally with a trailing pill (button). */
export function RowSkeleton({
  rows = 6,
  avatarSize = 46,
  trailing = false,
  label = "Loading",
}: {
  rows?: number;
  avatarSize?: number;
  trailing?: boolean;
  label?: string;
}) {
  const theme = useTheme();
  const pulse = usePulse();
  const bg = { backgroundColor: theme.backgroundElement };
  return (
    <Animated.View style={{ opacity: pulse }} accessibilityLabel={label} testID="row-skeleton">
      {Array.from({ length: rows }, (_, i) => (
        <View key={i} style={[styles.skRow, { borderBottomColor: theme.border }]}>
          <View
            style={[
              bg,
              { width: avatarSize, height: avatarSize, borderRadius: avatarSize / 2 },
            ]}
          />
          <View style={styles.skInfo}>
            <View style={[styles.skLine, bg, { width: "46%" }]} />
            <View style={[styles.skLine, bg, { width: i % 2 ? "70%" : "86%" }]} />
          </View>
          {trailing ? <View style={[styles.skPill, bg]} /> : null}
        </View>
      ))}
    </Animated.View>
  );
}

/**
 * Centred state: icon disc, title, body and up to two actions. `tone="error"`
 * renders the offline/error treatment; the primary action is a filled pill.
 */
export function StateView({
  icon,
  title,
  body,
  tone = "neutral",
  actionLabel,
  actionIcon,
  onAction,
  secondaryLabel,
  onSecondary,
  style,
  testID,
}: {
  icon: IconName;
  title: string;
  body?: string | null;
  tone?: "neutral" | "primary" | "error";
  actionLabel?: string;
  actionIcon?: IconName;
  onAction?: () => void;
  secondaryLabel?: string;
  onSecondary?: () => void;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}) {
  const theme = useTheme();
  const disc =
    tone === "error"
      ? theme.errorSurface
      : tone === "primary"
        ? theme.primarySurface
        : theme.backgroundElement;
  const iconColor =
    tone === "error" ? theme.error : tone === "primary" ? theme.primary : theme.textSecondary;
  return (
    <View style={[styles.state, style]} testID={testID}>
      <View style={[styles.stateIcon, { backgroundColor: disc }]}>
        <Ionicons name={icon} size={30} color={iconColor} />
      </View>
      <ThemedText style={styles.stateTitle}>{title}</ThemedText>
      {body ? (
        <ThemedText style={styles.stateBody} themeColor="textSecondary">
          {body}
        </ThemedText>
      ) : null}
      {actionLabel && onAction ? (
        <Pressable
          onPress={onAction}
          style={({ pressed }) => [
            styles.primaryBtn,
            { backgroundColor: BrandColors.primary },
            pressed && styles.pressed,
          ]}
          accessibilityRole="button"
        >
          {actionIcon ? (
            <Ionicons name={actionIcon} size={17} color={BrandColors.white} />
          ) : null}
          <ThemedText style={styles.primaryText}>{actionLabel}</ThemedText>
        </Pressable>
      ) : null}
      {secondaryLabel && onSecondary ? (
        <Pressable
          onPress={onSecondary}
          style={({ pressed }) => [
            styles.secondaryBtn,
            { borderColor: theme.border },
            pressed && styles.pressed,
          ]}
          accessibilityRole="button"
        >
          <ThemedText style={[styles.secondaryText, { color: theme.primary }]}>
            {secondaryLabel}
          </ThemedText>
        </Pressable>
      ) : null}
    </View>
  );
}

/** Small count pill (99+ capped); renders nothing for 0. */
export function CountBadge({
  count,
  style,
  testID,
}: {
  count: number;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}) {
  if (count <= 0) return null;
  return (
    <View
      style={[styles.badge, { backgroundColor: BrandColors.primary }, style]}
      testID={testID}
      accessibilityLabel={`${count} unread`}
    >
      <ThemedText style={styles.badgeText}>{count > 99 ? "99+" : count}</ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  skRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: Spacing.three,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  skInfo: { flex: 1, gap: Spacing.two },
  skLine: { height: 12, borderRadius: 6 },
  skPill: { width: 92, height: 36, borderRadius: BorderRadius.full },
  state: {
    alignItems: "center",
    justifyContent: "center",
    paddingTop: Spacing.six,
    paddingHorizontal: Spacing.five,
    gap: Spacing.two,
  },
  stateIcon: {
    width: 68,
    height: 68,
    borderRadius: 34,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: Spacing.one,
  },
  stateTitle: { fontSize: 18, lineHeight: 24, fontWeight: "700", textAlign: "center" },
  stateBody: { fontSize: 14, lineHeight: 21, textAlign: "center", maxWidth: 300 },
  primaryBtn: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    marginTop: Spacing.two,
    paddingHorizontal: 20,
    borderRadius: BorderRadius.full,
  },
  primaryText: { color: BrandColors.white, fontWeight: "700", fontSize: 14 },
  secondaryBtn: {
    marginTop: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingVertical: 10,
    borderRadius: BorderRadius.full,
    borderWidth: 1,
  },
  secondaryText: { fontSize: 13, fontWeight: "700" },
  pressed: { opacity: 0.65 },
  badge: {
    minWidth: 20,
    height: 20,
    paddingHorizontal: 5,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  badgeText: { color: BrandColors.white, fontSize: 11, lineHeight: 14, fontWeight: "800" },
});
