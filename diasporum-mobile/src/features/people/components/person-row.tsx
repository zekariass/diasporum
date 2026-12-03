/**
 * PersonRow — one person in a people list. Tapping the row opens their
 * profile; trailing actions are Follow / Follow back / Following ("Friends"
 * when both follow each other) and Message.
 * A person the viewer blocked shows a "Blocked" chip and no actions.
 */

import React from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { Avatar } from "@/features/feed/components/avatar";
import type { ProfileSummary } from "@/features/feed/types/feed-types";
import type { RelationshipView } from "@/features/profile/services/social-api";
import { useTheme } from "@/hooks/use-theme";
import { SocialLayout, TextStyles } from "@/shared/theme/text-styles";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";

export function displayNameOf(p: Pick<ProfileSummary, "displayName" | "username">): string {
  return p.displayName?.trim() || p.username;
}

function Chip({ label, tone }: { label: string; tone: "neutral" | "primary" | "error" }) {
  const theme = useTheme();
  const bg =
    tone === "primary" ? theme.primarySurface : tone === "error" ? theme.errorSurface : theme.backgroundElement;
  const fg = tone === "primary" ? theme.primary : tone === "error" ? theme.error : theme.textSecondary;
  return (
    <View style={[styles.chip, { backgroundColor: bg }]}>
      <ThemedText style={[styles.chipText, { color: fg }]}>{label}</ThemedText>
    </View>
  );
}

export function FollowButton({
  rel,
  busy,
  name,
  onPress,
  compact = false,
}: {
  rel: RelationshipView | undefined;
  busy: boolean;
  name: string;
  onPress: () => void;
  compact?: boolean;
}) {
  const theme = useTheme();
  const following = rel?.following ?? false;
  const friends = following && (rel?.followedBy ?? false);
  const label = friends ? "Friends" : following ? "Following" : rel?.followedBy ? "Follow back" : "Follow";
  return (
    <Pressable
      onPress={onPress}
      disabled={busy || !rel}
      hitSlop={6}
      style={({ pressed }) => [
        styles.followBtn,
        compact && styles.followCompact,
        following
          ? { backgroundColor: "transparent", borderColor: theme.border }
          : { backgroundColor: theme.primary, borderColor: theme.primary },
        (busy || pressed || !rel) && styles.pressed,
      ]}
      accessibilityRole="button"
      accessibilityLabel={following ? `Unfollow ${name}` : `${label} ${name}`}
      accessibilityState={{ busy, disabled: busy || !rel }}
    >
      {busy ? (
        <ActivityIndicator size="small" color={following ? theme.textSecondary : theme.onPrimary} />
      ) : (
        <>
          {following ? (
            <Ionicons name={friends ? "people" : "checkmark"} size={14} color={theme.text} />
          ) : null}
          <ThemedText style={[styles.followText, { color: following ? theme.text : theme.onPrimary }]}>
            {label}
          </ThemedText>
        </>
      )}
    </Pressable>
  );
}

export function PersonRow({
  person,
  rel,
  busy,
  messaging,
  subtitle,
  onOpen,
  onToggleFollow,
  onMessage,
}: {
  person: ProfileSummary;
  rel: RelationshipView | undefined;
  busy: boolean;
  messaging: boolean;
  /** Extra context line, e.g. "2 mutual connections". */
  subtitle?: string | null;
  onOpen: (p: ProfileSummary) => void;
  onToggleFollow: (p: ProfileSummary) => void;
  onMessage: (p: ProfileSummary) => void;
}) {
  const theme = useTheme();
  const name = displayNameOf(person);
  const bio = person.bio?.trim();
  const blocked = rel?.blockedByMe ?? false;

  return (
    <Pressable
      onPress={() => onOpen(person)}
      style={({ pressed }) => [
        styles.row,
        { borderBottomColor: theme.divider },
        pressed && { backgroundColor: theme.pressed },
      ]}
      accessibilityRole="button"
      accessibilityLabel={`Open ${name}'s profile`}
      testID={`person-row-${person.id}`}
    >
      <Avatar name={name} mediaId={blocked ? null : person.avatarMediaId} userId={person.id} size={SocialLayout.avatarRow} />
      <View style={styles.info}>
        <View style={styles.nameRow}>
          <ThemedText style={styles.name} numberOfLines={1}>
            {name}
          </ThemedText>
          {blocked ? <Chip label="Blocked" tone="error" /> : null}
        </View>
        <ThemedText style={styles.handle} themeColor="textSecondary" numberOfLines={1}>
          @{person.username}
          {subtitle ? ` · ${subtitle}` : ""}
        </ThemedText>
        {!blocked && rel?.followedBy && !rel.following ? (
          <ThemedText style={styles.relation} themeColor="textSecondary">
            Follows you
          </ThemedText>
        ) : null}
        {bio && !blocked ? (
          <ThemedText style={styles.bio} numberOfLines={2}>
            {bio}
          </ThemedText>
        ) : null}
      </View>
      {!blocked ? (
        <View style={styles.actions}>
          <Pressable
            onPress={() => onMessage(person)}
            disabled={messaging}
            hitSlop={6}
            style={({ pressed }) => [
              styles.iconBtn,
              { borderColor: theme.border, backgroundColor: theme.background },
              (pressed || messaging) && styles.pressed,
            ]}
            accessibilityRole="button"
            accessibilityLabel={`Message ${name}`}
            accessibilityState={{ busy: messaging }}
          >
            {messaging ? (
              <ActivityIndicator size="small" color={theme.textSecondary} />
            ) : (
              <Ionicons name="chatbubble-ellipses-outline" size={18} color={theme.text} />
            )}
          </Pressable>
          <FollowButton rel={rel} busy={busy} name={name} onPress={() => onToggleFollow(person)} compact />
        </View>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: Spacing.three,
    paddingVertical: 12,
    gap: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  info: { flex: 1, minWidth: 0, gap: 2 },
  nameRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  name: { ...TextStyles.name, flexShrink: 1 },
  handle: { ...TextStyles.meta },
  relation: { ...TextStyles.caption },
  bio: { ...TextStyles.body, marginTop: 2 },
  chip: { paddingHorizontal: 7, paddingVertical: 3, borderRadius: 8 },
  chipText: { fontSize: 10, lineHeight: 14, fontWeight: "700" },
  actions: { flexDirection: "row", alignItems: "center", gap: Spacing.two },
  iconBtn: {
    width: 32,
    height: 32,
    borderRadius: BorderRadius.full,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  followBtn: {
    minWidth: 92,
    height: 32,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    paddingHorizontal: 12,
    borderRadius: BorderRadius.full,
    borderWidth: 1,
  },
  followCompact: { minWidth: 86 },
  followText: { ...TextStyles.buttonSmall },
  pressed: { opacity: 0.6 },
});
