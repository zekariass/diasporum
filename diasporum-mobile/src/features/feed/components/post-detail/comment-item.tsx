/**
 * One comment on the post detail screen, in the same thread structure as the
 * Home feed: avatar column, name and time on one line, the text, then Reply /
 * Delete. Replies to a comment sit indented under it; a hairline separates
 * each top-level comment from the one above.
 */
import React from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { ThemedText } from "@/components/themed-text";
import { useNow } from "@/hooks/use-now";
import { Avatar } from "@/shared/components/social/avatar";
import { PremiumBadge } from "@/shared/components/social/premium-badge";
import { SocialLayout, TextStyles } from "@/shared/theme/text-styles";
import { Spacing } from "@/shared/theme/spacing";
import { useTheme } from "@/hooks/use-theme";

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
  divider = false,
  author,
  authorName,
  isOwn,
  onReply,
  onDelete,
  onOpenAuthor,
}: {
  comment: CommentRow;
  isReply: boolean;
  /** Hairline above the row: every top-level comment but the first. */
  divider?: boolean;
  author: ProfileSummary | null;
  authorName: string;
  isOwn: boolean;
  onReply: () => void;
  onDelete: () => void;
  onOpenAuthor: () => void;
}) {
  const now = useNow();
  const theme = useTheme();
  return (
    <View
      style={[
        styles.row,
        isReply && styles.reply,
        divider && [styles.divider, { borderTopColor: theme.borderSubtle }],
      ]}
    >
      <Pressable
        style={isReply ? undefined : styles.avatarCol}
        onPress={onOpenAuthor}
        disabled={isOwn}
        accessibilityRole="link"
        accessibilityLabel={`View ${authorName}'s profile`}
      >
        <Avatar
          name={authorName}
          mediaId={author?.avatarMediaId}
          userId={comment.authorId}
          size={isReply ? 28 : SocialLayout.avatarFeed}
        />
      </Pressable>
      <View style={styles.body}>
        <ThemedText style={styles.metaRow} numberOfLines={1}>
          <ThemedText style={TextStyles.name}>{authorName}</ThemedText>
          {author?.premiumBadge ? <> <PremiumBadge /></> : null}
          <ThemedText style={TextStyles.caption} themeColor="textSecondary">
            {`  ${timeAgo(comment.createdAt, now)}`}
          </ThemedText>
        </ThemedText>
        <ThemedText style={TextStyles.postBody}>{comment.body}</ThemedText>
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
  // Same gutter, avatar column and gap as post-item's thread rows, so the
  // text of the post and its replies line up in one column.
  row: {
    flexDirection: "row",
    gap: SocialLayout.avatarGap,
    width: "100%",
    maxWidth: 720,
    alignSelf: "center",
    paddingHorizontal: SocialLayout.gutter,
    paddingTop: Spacing.three,
  },
  divider: { borderTopWidth: StyleSheet.hairlineWidth },
  reply: {
    paddingTop: Spacing.two,
    paddingLeft: SocialLayout.gutter + SocialLayout.avatarFeed + SocialLayout.avatarGap,
  },
  avatarCol: { width: SocialLayout.avatarFeed, alignItems: "center" },
  body: { flex: 1, minWidth: 0, gap: 4 },
  metaRow: { minHeight: 24 },
  actions: { flexDirection: "row", gap: Spacing.three, minHeight: Spacing.two },
  action: { paddingVertical: Spacing.one + 2 },
  pressed: { opacity: 0.55 },
});
