/**
 * ActionBar — Like · Reply · Share ········ Save.
 * Spec: docs/design/social/SOCIAL_COMPONENT_GUIDELINES.md §10.
 *
 * - Quiet at rest (textSecondary outline icons, 20 pt); colour only for the
 *   viewer's own state (liked = filled red, saved = filled ink).
 * - Counts of 0 are hidden. Counts are tabular so slots never shift.
 * - Repost is intentionally absent: the backend has no repost/quote
 *   endpoints (README capability matrix → [Needs backend]). No dead button.
 * - Labels stay "Like"/"Unlike"/"Save post"… with counts in
 *   accessibilityValue, so screen readers hear "Like, 25 likes".
 */
import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { IconSize, SocialLayout, TextStyles } from "@/shared/theme/text-styles";
import { compactCount } from "@/shared/utils/intl";

export interface ActionBarProps {
  size?: "feed" | "detail";
  liked?: boolean;
  likeCount?: number;
  replyCount?: number;
  saved?: boolean;
  /** Omit to hide the action (e.g. polls have no like). */
  onLike?: () => void;
  onReply?: () => void;
  onShare?: () => void;
  onSave?: () => void;
  repliesDisabled?: boolean;
  /** Override the reply label (kept for tests: "0 replies" / "Comment"). */
  replyLabel?: string;
}

export function ActionBar({
  size = "feed",
  liked = false,
  likeCount = 0,
  replyCount = 0,
  saved = false,
  onLike,
  onReply,
  onShare,
  onSave,
  repliesDisabled = false,
  replyLabel,
}: ActionBarProps) {
  const theme = useTheme();
  const detail = size === "detail";
  const iconSize = detail ? IconSize.actionDetail : IconSize.action;
  const showCounts = !detail;

  const slot = (
    key: string,
    icon: React.ComponentProps<typeof Ionicons>["name"],
    color: string,
    onPress: (() => void) | undefined,
    label: string,
    count: string,
    value?: string,
    extra?: object,
  ) => (
    <Pressable
      key={key}
      onPress={onPress}
      hitSlop={{ top: 6, bottom: 6, left: 4, right: 4 }}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityValue={value ? { text: value } : undefined}
      style={({ pressed }) => [styles.slot, extra]}
      testID={`action-${key}`}
    >
      {({ pressed }) => (
        <>
          <View
            style={[
              styles.iconWrap,
              pressed && { backgroundColor: theme.pressed },
            ]}
          >
            <Ionicons name={icon} size={iconSize} color={color} />
          </View>
          {showCounts && count ? (
            <ThemedText style={[TextStyles.count, styles.count, { color }]}>
              {count}
            </ThemedText>
          ) : null}
        </>
      )}
    </Pressable>
  );

  return (
    <View style={[styles.bar, detail && styles.barDetail]}>
      {onLike
        ? slot(
            "like",
            liked ? "heart" : "heart-outline",
            liked ? theme.like : theme.textSecondary,
            onLike,
            liked ? "Unlike" : "Like",
            compactCount(likeCount),
            likeCount > 0 ? `${likeCount} ${likeCount === 1 ? "like" : "likes"}` : undefined,
          )
        : null}
      {onReply
        ? slot(
            "reply",
            "chatbubble-outline",
            repliesDisabled ? theme.textTertiary : theme.textSecondary,
            onReply,
            replyLabel ?? `${replyCount} ${replyCount === 1 ? "reply" : "replies"}`,
            compactCount(replyCount),
          )
        : null}
      {onShare
        ? slot(
            "share",
            "paper-plane-outline",
            theme.textSecondary,
            onShare,
            "Share post",
            "",
          )
        : null}
      {onSave
        ? slot(
            "save",
            saved ? "bookmark" : "bookmark-outline",
            saved ? theme.text : theme.textSecondary,
            onSave,
            saved ? "Unsave post" : "Save post",
            "",
            undefined,
            styles.saveSlot,
          )
        : null}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: SocialLayout.actionBarHeight,
    // Optical alignment: icon glyph lines up with the text column.
    marginLeft: -8,
  },
  barDetail: { justifyContent: "space-between", marginLeft: 0 },
  slot: {
    minWidth: SocialLayout.actionMinWidth,
    minHeight: SocialLayout.actionBarHeight,
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
  },
  iconWrap: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  count: { fontSize: 12, lineHeight: 16 },
  saveSlot: { marginLeft: "auto", minWidth: 0, justifyContent: "flex-end" },
});
