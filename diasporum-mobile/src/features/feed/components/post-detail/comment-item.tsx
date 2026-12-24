/**
 * One comment on the post detail screen (concept "Post"): small avatar, name
 * and time, the text, then Reply / Delete. Replies sit indented under their
 * parent.
 */
import React from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { ThemedText } from "@/components/themed-text";
import { useNow } from "@/hooks/use-now";
import { Avatar } from "@/shared/components/social/avatar";
import { SocialLayout, TextStyles } from "@/shared/theme/text-styles";
import { Spacing } from "@/shared/theme/spacing";

import type { CommentRow, ProfileSummary } from "../../types/feed-types";
import { timeAgo } from "../../utils/time-ago";

function TextAction({
  label,
  accessibilityLabel,
  onPress,
}: {
  label: string;
  accessibilityLabel: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      style={({ pressed }) => [styles.action, pressed && styles.pressed]}
    >
      <ThemedText style={TextStyles.labelSmall} themeColor="textSecondary">
        {label}
      </ThemedText>
    </Pressable>
  );
}

export function CommentItem({
  comment,
  isReply,
  author,
  authorName,
  isOwn,
  onReply,
  onDelete,
  onOpenAuthor,
}: {
  comment: CommentRow;
  isReply: boolean;
  author: ProfileSummary | null;
  authorName: string;
  isOwn: boolean;
  onReply: () => void;
  onDelete: () => void;
  onOpenAuthor: () => void;
}) {
  const now = useNow();
  return (
    <View style={[styles.row, isReply && styles.reply]}>
      <Pressable
        onPress={onOpenAuthor}
        disabled={isOwn}
        accessibilityRole="link"
        accessibilityLabel={`View ${authorName}'s profile`}
      >
        <Avatar
          name={authorName}
          mediaId={author?.avatarMediaId}
          userId={comment.authorId}
          size={isReply ? 28 : SocialLayout.avatarReply}
        />
      </Pressable>
      <View style={styles.body}>
        <View style={styles.metaRow}>
          <ThemedText style={[TextStyles.labelSmall, styles.name]} numberOfLines={1}>
            {authorName}
          </ThemedText>
          <ThemedText style={TextStyles.caption} themeColor="textMuted">
            {timeAgo(comment.createdAt, now)}
          </ThemedText>
        </View>
        <ThemedText style={TextStyles.secondary}>{comment.body}</ThemedText>
        <View style={styles.actions}>
          {!isReply ? (
            <TextAction label="Reply" accessibilityLabel="Reply to comment" onPress={onReply} />
          ) : null}
          {isOwn ? (
            <TextAction label="Delete" accessibilityLabel="Delete comment" onPress={onDelete} />
          ) : null}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    gap: Spacing.two + 4,
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.two + 4,
  },
  reply: { paddingLeft: Spacing.three + SocialLayout.avatarReply + Spacing.two + 4 },
  body: { flex: 1, gap: 2 },
  metaRow: { flexDirection: "row", alignItems: "baseline", gap: Spacing.two },
  name: { flexShrink: 1 },
  actions: { flexDirection: "row", gap: Spacing.three, minHeight: Spacing.two },
  action: { paddingVertical: Spacing.one + 2 },
  pressed: { opacity: 0.55 },
});
