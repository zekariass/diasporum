/**
 * Post detail reply composer (concept "Post"): the member's avatar, a rounded
 * input and a round send button, with the "Replying to …" bar and any submit
 * error above it.
 */
import React from "react";
import { ActivityIndicator, Pressable, StyleSheet, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { Fonts } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";
import { Avatar } from "@/shared/components/social/avatar";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { SocialLayout, TextStyles } from "@/shared/theme/text-styles";

export function ReplyComposer({
  inputRef,
  me,
  value,
  onChangeText,
  onSubmit,
  enabled,
  submitting,
  replyingTo,
  onCancelReply,
  error,
}: {
  inputRef: React.RefObject<React.ComponentRef<typeof TextInput> | null>;
  me: { id: string | null; name: string | null; avatarMediaId: string | null };
  value: string;
  onChangeText: (text: string) => void;
  onSubmit: () => void;
  /** False when the author turned comments off. */
  enabled: boolean;
  submitting: boolean;
  /** Name of the commenter being answered, if any. */
  replyingTo: string | null;
  onCancelReply: () => void;
  error: string | null;
}) {
  const theme = useTheme();
  const canSend = enabled && !submitting && value.trim().length > 0;
  return (
    <View style={[styles.root, { borderTopColor: theme.borderSubtle, backgroundColor: theme.canvas }]}>
      {replyingTo ? (
        <View style={[styles.replyBar, { backgroundColor: theme.surface }]}>
          <ThemedText style={TextStyles.caption} themeColor="textSecondary">
            Replying to <ThemedText style={TextStyles.labelSmall}>{replyingTo}</ThemedText>
          </ThemedText>
          <Pressable onPress={onCancelReply} hitSlop={8} accessibilityRole="button" accessibilityLabel="Cancel reply">
            <Ionicons name="close" size={17} color={theme.textSecondary} />
          </Pressable>
        </View>
      ) : null}
      {error ? (
        <ThemedText style={[TextStyles.caption, styles.error]} themeColor="danger">
          {error}
        </ThemedText>
      ) : null}
      <View style={styles.row}>
        <View style={styles.avatar}>
          <Avatar name={me.name} mediaId={me.avatarMediaId} userId={me.id} size={SocialLayout.avatarReply} />
        </View>
        <TextInput
          ref={inputRef}
          style={[styles.input, { color: theme.textPrimary, backgroundColor: theme.surface }]}
          placeholder={!enabled ? "Comments are disabled" : replyingTo ? "Write a reply…" : "Add a reply…"}
          accessibilityLabel="Comment"
          editable={enabled && !submitting}
          placeholderTextColor={theme.textMuted}
          value={value}
          onChangeText={onChangeText}
          multiline
          maxLength={2000}
        />
        <Pressable
          onPress={onSubmit}
          disabled={!canSend}
          style={({ pressed }) => [
            styles.send,
            { backgroundColor: theme.brand, opacity: canSend ? (pressed ? 0.8 : 1) : 0.4 },
          ]}
          accessibilityRole="button"
          accessibilityLabel="Send comment"
          accessibilityState={{ disabled: !canSend, busy: submitting }}
        >
          {submitting ? (
            <ActivityIndicator size="small" color={theme.textOnBrand} />
          ) : (
            <Ionicons name="send" size={18} color={theme.textOnBrand} />
          )}
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { borderTopWidth: StyleSheet.hairlineWidth, paddingBottom: Spacing.two },
  replyBar: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
  error: { paddingHorizontal: Spacing.three, paddingTop: Spacing.one },
  row: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: Spacing.two + 2,
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.two + 2,
  },
  avatar: { marginBottom: (44 - SocialLayout.avatarReply) / 2 },
  input: {
    flex: 1,
    minHeight: 44,
    maxHeight: 100,
    borderRadius: BorderRadius.xl,
    paddingHorizontal: Spacing.three,
    paddingTop: 12,
    paddingBottom: 12,
    fontFamily: Fonts.regular,
    fontSize: 15,
  },
  send: {
    width: 44,
    height: 44,
    borderRadius: BorderRadius.full,
    alignItems: "center",
    justifyContent: "center",
  },
});
