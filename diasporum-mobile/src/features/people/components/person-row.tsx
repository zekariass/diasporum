/**
 * PersonRow — one person in a people list. Tapping the row opens their
 * profile; trailing actions are Follow / Follow back / Following ("Friends"
 * when both follow each other) and Message.
 * A person the viewer blocked shows a "Blocked" chip and no actions.
 * The "card" variant (People screen) is the compact concept row: a smaller
 * avatar, a "From … · city" line instead of handle and bio, and soft buttons.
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
    tone === "primary" ? theme.brandSubtle : tone === "error" ? theme.errorSurface : theme.backgroundElement;
  const fg = tone === "primary" ? theme.brand : tone === "error" ? theme.error : theme.textSecondary;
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
  tone = "solid",
  iconOnlyWhenFollowing = false,
}: {
  rel: RelationshipView | undefined;
  busy: boolean;
  name: string;
  onPress: () => void;
  compact?: boolean;
  /** solid: brand fill; soft: brand tint (concept "Connect" pill). */
  tone?: "solid" | "soft";
  /**
   * Once following, shrink to a round icon (state in the a11y hint) so a
   * narrow row keeps room for the name; Follow / Follow back stay labelled.
   */
  iconOnlyWhenFollowing?: boolean;
}) {
  const theme = useTheme();
  const following = rel?.following ?? false;
  const friends = following && (rel?.followedBy ?? false);
  const label = friends ? "Friends" : following ? "Following" : rel?.followedBy ? "Follow back" : "Follow";
  const fill = tone === "soft" ? theme.brandSubtle : theme.brand;
  const onFill = tone === "soft" ? theme.textOnBrandSubtle : theme.textOnBrand;
  const iconOnly = iconOnlyWhenFollowing && following;
  return (
    <Pressable
      onPress={onPress}
      disabled={busy || !rel}
      hitSlop={6}
      style={({ pressed }) => [
        styles.followBtn,
        compact && styles.followCompact,
        iconOnly && styles.followIcon,
        following
          ? { backgroundColor: "transparent", borderColor: theme.border }
          : { backgroundColor: fill, borderColor: fill },
        (busy || pressed || !rel) && styles.pressed,
      ]}
      accessibilityRole="button"
      accessibilityLabel={following ? `Unfollow ${name}` : `${label} ${name}`}
      accessibilityHint={iconOnly ? label : undefined}
      accessibilityState={{ busy, disabled: busy || !rel }}
    >
      {busy ? (
        <ActivityIndicator size="small" color={following ? theme.textSecondary : onFill} />
      ) : (
        <>
          {following ? (
            <Ionicons name={friends ? "people" : "checkmark"} size={iconOnly ? 16 : 14} color={theme.text} />
          ) : null}
          {iconOnly ? null : (
            <ThemedText style={[styles.followText, { color: following ? theme.text : onFill }]}>
              {label}
            </ThemedText>
          )}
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
  variant = "list",
  origin,
  divider = true,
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
  variant?: "list" | "card";
  /** Name of the person's origin country ("card" variant). */
  origin?: string | null;
  /** Hairline above the row ("card" variant) or below it ("list"). */
  divider?: boolean;
  onOpen: (p: ProfileSummary) => void;
  onToggleFollow: (p: ProfileSummary) => void;
  onMessage: (p: ProfileSummary) => void;
}) {
  const theme = useTheme();
  const name = displayNameOf(person);
  const bio = person.bio?.trim();
  const blocked = rel?.blockedByMe ?? false;
  const card = variant === "card";
  const followsYou = !blocked && !!rel?.followedBy && !rel.following;
  const cardLine = [
    origin ? `From ${origin}` : `@${person.username}`,
    person.city?.trim() || null,
    subtitle,
    followsYou ? "Follows you" : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <Pressable
      onPress={() => onOpen(person)}
      style={({ pressed }) => [
        styles.row,
        card
          ? [styles.cardRow, divider && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.divider }]
          : divider && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.divider },
        pressed && { backgroundColor: theme.pressed },
      ]}
      accessibilityRole="button"
      accessibilityLabel={`Open ${name}'s profile`}
      testID={`person-row-${person.id}`}
    >
      <Avatar
        name={name}
        mediaId={blocked ? null : person.avatarMediaId}
        userId={person.id}
        size={card ? SocialLayout.avatarFeed : SocialLayout.avatarRow}
      />
      <View style={styles.info}>
        <View style={styles.nameRow}>
          <ThemedText style={styles.name} numberOfLines={1}>
            {name}
          </ThemedText>
          {blocked ? <Chip label="Blocked" tone="error" /> : null}
        </View>
        {card ? (
          <ThemedText style={styles.relation} themeColor="textSecondary" numberOfLines={1}>
            {cardLine}
          </ThemedText>
        ) : (
          <ThemedText style={styles.handle} themeColor="textSecondary" numberOfLines={1}>
            @{person.username}
            {subtitle ? ` · ${subtitle}` : ""}
          </ThemedText>
        )}
        {followsYou && !card ? (
          <ThemedText style={styles.relation} themeColor="textSecondary">
            Follows you
          </ThemedText>
        ) : null}
        {bio && !blocked && !card ? (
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
          <FollowButton
            rel={rel}
            busy={busy}
            name={name}
            onPress={() => onToggleFollow(person)}
            compact
            tone={card ? "soft" : "solid"}
            iconOnlyWhenFollowing={card}
          />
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
  },
  cardRow: { paddingVertical: Spacing.two + 2 },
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
  followIcon: { minWidth: 32, width: 32, paddingHorizontal: 0 },
  followText: { ...TextStyles.buttonSmall },
  pressed: { opacity: 0.6 },
});
