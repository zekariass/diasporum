/**
 * Post detail action row, matching the Home feed's thread row: like and
 * replies with their counts, translate, then save and share at the right.
 */
import React from "react";
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { Spacing } from "@/shared/theme/spacing";

import type { PostTranslation } from "../../hooks/use-post-translation";
import { TranslateGlyph, translateButtonProps } from "../translation-status";

function Action({
  icon,
  color,
  count,
  label,
  onPress,
  style,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  color: string;
  count?: number;
  label: string;
  onPress: () => void;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <Pressable
      onPress={onPress}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [styles.action, pressed && styles.pressed, style]}
    >
      <Ionicons name={icon} size={20} color={color} />
      {count !== undefined ? <ThemedText style={[{ color }, styles.count]} numberOfLines={1}>{count}</ThemedText> : null}
    </Pressable>
  );
}

export function DetailActionBar({
  liked,
  reactionCount,
  commentCount,
  shareCount,
  saved,
  tx,
  onLike,
  onComments,
  onShare,
  onSave,
}: {
  liked: boolean;
  reactionCount: number;
  commentCount: number;
  shareCount: number;
  saved: boolean;
  /** Translation state; null hides the translate action (no text, or a poll). */
  tx: PostTranslation | null;
  onLike: () => void;
  onComments: () => void;
  onShare: () => void;
  onSave: () => void;
}) {
  const theme = useTheme();
  return (
    <View style={styles.row}>
      <Action
        icon={liked ? "heart" : "heart-outline"}
        color={liked ? theme.like : theme.textSecondary}
        count={reactionCount}
        onPress={onLike}
        label={liked ? "Unlike" : "Like"}
      />
      <Action
        icon="chatbubble-outline"
        color={theme.textSecondary}
        count={commentCount}
        onPress={onComments}
        label="Comments"
      />
      {tx ? (
        <Pressable {...translateButtonProps(tx)} hitSlop={8} style={({ pressed }) => [styles.action, pressed && styles.pressed]}>
          <TranslateGlyph tx={tx} />
        </Pressable>
      ) : null}
      <Action
        icon={saved ? "bookmark" : "bookmark-outline"}
        color={saved ? theme.brand : theme.textSecondary}
        onPress={onSave}
        label={saved ? "Unsave post" : "Save post"}
        style={styles.save}
      />
      <Action
        icon="paper-plane-outline"
        color={theme.textSecondary}
        count={shareCount}
        onPress={onShare}
        label="Share post"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  // Same sizes as post-item's thread actions.
  row: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: Spacing.one },
  action: { flexDirection: "row", alignItems: "center", gap: 4, minWidth: 44, minHeight: 32, flexShrink: 1 },
  count: { fontSize: 13, lineHeight: 18, flexShrink: 1 },
  save: { marginLeft: "auto", minWidth: 0, flexShrink: 0 },
  pressed: { opacity: 0.55 },
});
