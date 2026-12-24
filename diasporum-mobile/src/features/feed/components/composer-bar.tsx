/**
 * ComposerBar — Figma "Composer Bar": avatar, a one-line prompt and a photo
 * shortcut. Polls and help requests start from the Create tab.
 */
import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { Space } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import { Avatar } from "./avatar";

interface Props {
  displayName?: string | null;
  avatarMediaId?: string | null;
  /** The signed-in user, so the avatar colour matches their posts. */
  userId?: string | null;
  /** Replaces the default "open the composer" (a community page switches community first). */
  onPress?: () => void;
}

export function ComposerBar({ displayName, avatarMediaId, userId, onPress }: Props) {
  const theme = useTheme();
  const router = useRouter();
  const first = displayName?.trim().split(/\s+/)[0];
  const prompt = first ? `What's new, ${first}?` : "What's new in your community?";

  return (
    <Pressable
      onPress={onPress ?? (() => router.push("/(app)/posts/create" as never))}
      style={({ pressed }) => [styles.row, { borderBottomColor: theme.divider }, pressed && styles.pressed]}
      accessibilityRole="button"
      accessibilityLabel="Create a post"
    >
      <Avatar name={displayName} mediaId={avatarMediaId} userId={userId} size={40} />
      <View style={styles.copy}>
        <ThemedText style={TextStyles.body} themeColor="textMuted" numberOfLines={1}>
          {prompt}
        </ThemedText>
      </View>
      <Ionicons name="image-outline" size={22} color={theme.textSecondary} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: Space.md,
    width: "100%",
    maxWidth: 720,
    alignSelf: "center",
    paddingHorizontal: Space.lg,
    paddingVertical: Space.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  copy: { flex: 1, minWidth: 0 },
  pressed: { opacity: 0.6 },
});
