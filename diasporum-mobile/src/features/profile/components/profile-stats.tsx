/**
 * ProfileStats — compact three-column statistics card (posts / followers /
 * following). Counts render as "—" until the first response arrives. Posts
 * jumps to the Posts tab; Followers / Following open the People screen.
 */

import React from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";

interface Props {
  posts: number | null;
  followers: number | null;
  following: number | null;
  onPostsPress?: () => void;
  onFollowersPress?: () => void;
  onFollowingPress?: () => void;
}

function Stat({
  count,
  label,
  hint,
  onPress,
}: {
  count: number | null;
  label: string;
  hint: string;
  onPress?: () => void;
}) {
  const body = (
    <>
      <ThemedText style={styles.count}>{count ?? "—"}</ThemedText>
      <ThemedText style={styles.label} themeColor="textSecondary">
        {label}
      </ThemedText>
    </>
  );
  const a11yLabel = count == null ? label : `${count} ${label.toLowerCase()}`;
  if (!onPress) {
    return (
      <View style={styles.stat} accessible accessibilityLabel={a11yLabel}>
        {body}
      </View>
    );
  }
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={a11yLabel}
      accessibilityHint={hint}
      style={({ pressed }) => [styles.stat, pressed && styles.pressed]}
    >
      {body}
    </Pressable>
  );
}

export function ProfileStats({
  posts,
  followers,
  following,
  onPostsPress,
  onFollowersPress,
  onFollowingPress,
}: Props) {
  const theme = useTheme();
  return (
    <View
      style={[styles.card, { backgroundColor: theme.backgroundElement }]}
      accessibilityLabel="Profile statistics"
    >
      <Stat
        count={posts}
        label={posts === 1 ? "Post" : "Posts"}
        hint="Shows your posts"
        onPress={onPostsPress}
      />
      <View style={[styles.divider, { backgroundColor: theme.border }]} />
      <Stat
        count={followers}
        label={followers === 1 ? "Follower" : "Followers"}
        hint="Opens People"
        onPress={onFollowersPress}
      />
      <View style={[styles.divider, { backgroundColor: theme.border }]} />
      <Stat
        count={following}
        label="Following"
        hint="Opens People"
        onPress={onFollowingPress}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: "row",
    alignItems: "center",
    marginHorizontal: Spacing.three,
    marginTop: Spacing.three,
    borderRadius: BorderRadius.lg,
    paddingVertical: Spacing.one,
  },
  stat: {
    flex: 1,
    minHeight: 52,
    alignItems: "center",
    justifyContent: "center",
    gap: 1,
    borderRadius: BorderRadius.md,
  },
  divider: { width: StyleSheet.hairlineWidth, height: 28 },
  count: { fontSize: 18, fontWeight: "800", lineHeight: 24 },
  label: { fontSize: 12, lineHeight: 16 },
  pressed: { opacity: 0.6 },
});
