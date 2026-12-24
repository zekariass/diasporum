/**
 * Profile header (Figma "Profile"): community / invite / settings actions, then
 * name, handle, active community and avatar, bio, origin → where the member
 * lives, the posts / followers / following stats, and the edit and share buttons.
 */
import React, { useCallback, useState } from "react";
import { Pressable, StyleSheet, View, type TextLayoutEvent } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { Avatar } from "@/shared/components/social/avatar";
import { BorderRadius, Space } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";

const BIO_LINES = 3;

function BarButton({
  icon,
  label,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [styles.barButton, pressed && styles.pressed]}
    >
      <Ionicons name={icon} size={22} color={theme.text} />
    </Pressable>
  );
}

export function ProfileActionsBar({
  onSwitchCommunity,
  onInvite,
  onSettings,
}: {
  onSwitchCommunity: () => void;
  onInvite: () => void;
  onSettings: () => void;
}) {
  return (
    <View style={styles.bar}>
      {/* Globe means Language in Settings; this switches community. */}
      <BarButton icon="swap-horizontal-outline" label="Switch community" onPress={onSwitchCommunity} />
      <View style={styles.barRight}>
        {/* Not the paper plane: posts use that for Share. */}
        <BarButton icon="person-add-outline" label="Invite friends" onPress={onInvite} />
        <BarButton icon="settings-outline" label="Settings" onPress={onSettings} />
      </View>
    </View>
  );
}

/**
 * Expandable bio. Keyed by its text so an edited bio starts collapsed and is
 * measured again.
 */
function Bio({ bio }: { bio: string }) {
  const theme = useTheme();
  const [expanded, setExpanded] = useState(false);
  const [canExpand, setCanExpand] = useState(false);
  const onTextLayout = useCallback(
    (e: TextLayoutEvent) => {
      if (e.nativeEvent.lines.length > BIO_LINES) setCanExpand(true);
    },
    [],
  );
  return (
    <View>
      <ThemedText style={TextStyles.body} numberOfLines={expanded ? undefined : BIO_LINES} onTextLayout={onTextLayout}>
        {bio}
      </ThemedText>
      {canExpand ? (
        <Pressable
          onPress={() => setExpanded((v) => !v)}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={expanded ? "Show less bio" : "Show full bio"}
        >
          <ThemedText style={[TextStyles.labelSmall, { color: theme.textBrand }]}>
            {expanded ? "Show less" : "more"}
          </ThemedText>
        </Pressable>
      ) : null}
    </View>
  );
}

/** One column of the stats row; pressable when it leads somewhere. */
function Stat({
  value,
  noun,
  onPress,
}: {
  value: number | null;
  noun: string;
  onPress?: () => void;
}) {
  const shown = value === null ? "–" : value.toLocaleString();
  const content = (
    <>
      <ThemedText style={TextStyles.headline}>{shown}</ThemedText>
      <ThemedText style={TextStyles.caption} themeColor="textSecondary">
        {noun.charAt(0).toUpperCase() + noun.slice(1)}
      </ThemedText>
    </>
  );
  if (!onPress) {
    return (
      <View style={styles.stat} accessible accessibilityLabel={`${shown} ${noun}`}>
        {content}
      </View>
    );
  }
  return (
    <Pressable
      onPress={onPress}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={`${shown} ${noun}`}
      style={({ pressed }) => [styles.stat, pressed && styles.pressed]}
    >
      {content}
    </Pressable>
  );
}

/** "Eritrea → Berlin": where the member comes from, then where they live now. */
function journeyLine(origin: string | null, livingIn: string | null): string | null {
  if (origin && livingIn) return `${origin} → ${livingIn}`;
  if (origin) return `From ${origin}`;
  return livingIn;
}

function OutlineButton({ label, onPress }: { label: string; onPress: () => void }) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: theme.surfaceRaised, borderColor: theme.borderDefault },
        pressed && styles.pressed,
      ]}
    >
      <ThemedText style={TextStyles.labelSmall}>{label}</ThemedText>
    </Pressable>
  );
}

export function ProfileHeader({
  userId,
  displayName,
  username,
  bio,
  city,
  originCountry,
  currentCountry,
  communityName,
  avatarMediaId,
  planName,
  posts,
  followers,
  following,
  onAvatarPress,
  onPeople,
  onEdit,
  onShare,
}: {
  /** Profile owner, so the avatar colour matches their posts. */
  userId: string | null;
  displayName: string | null;
  username: string | null;
  bio: string | null;
  city: string | null;
  originCountry: string | null;
  currentCountry: string | null;
  /** The community the member is browsing, shown as a pill under the handle. */
  communityName: string | null;
  avatarMediaId: string | null;
  /** The paid plan in force, shown as a badge beside the name. */
  planName: string | null;
  posts: number | null;
  followers: number | null;
  following: number | null;
  onAvatarPress: () => void;
  onPeople: () => void;
  onEdit: () => void;
  onShare: () => void;
}) {
  const theme = useTheme();
  const place = journeyLine(originCountry, city ?? currentCountry);
  return (
    <View style={styles.header}>
      <View style={styles.top}>
        <View style={styles.identity}>
          <View style={styles.nameRow}>
            <ThemedText style={[TextStyles.title, styles.shrink]} accessibilityRole="header">
              {displayName ?? "Diasporum member"}
            </ThemedText>
            {planName ? (
              <View style={[styles.plan, { backgroundColor: theme.premiumSubtle }]}>
                <Ionicons name="diamond-outline" size={12} color={theme.premium} />
                <ThemedText style={[TextStyles.tabLabel, { color: theme.premium }]}>{planName}</ThemedText>
              </View>
            ) : null}
          </View>
          {username ? (
            <ThemedText style={TextStyles.body} themeColor="textSecondary">@{username}</ThemedText>
          ) : null}
          {communityName ? (
            <View style={[styles.community, { backgroundColor: theme.brandSubtle }]}>
              <Ionicons name="people" size={12} color={theme.textOnBrandSubtle} />
              <ThemedText style={[TextStyles.labelSmall, styles.shrink, { color: theme.textOnBrandSubtle }]} numberOfLines={1}>
                {communityName}
              </ThemedText>
            </View>
          ) : null}
        </View>
        <Pressable onPress={onAvatarPress} accessibilityRole="button" accessibilityLabel="Change profile photo">
          <Avatar name={displayName} mediaId={avatarMediaId} userId={userId} size={72} />
        </Pressable>
      </View>

      {bio ? <Bio key={bio} bio={bio} /> : null}

      {place ? (
        <View style={styles.place}>
          <Ionicons name="location-outline" size={14} color={theme.textSecondary} />
          <ThemedText style={[TextStyles.secondary, styles.shrink]} themeColor="textSecondary">{place}</ThemedText>
        </View>
      ) : null}

      <View style={[styles.stats, { borderColor: theme.borderSubtle }]}>
        <Stat value={posts} noun={posts === 1 ? "post" : "posts"} />
        <Stat value={followers} noun={followers === 1 ? "follower" : "followers"} onPress={onPeople} />
        <Stat value={following} noun="following" onPress={onPeople} />
      </View>

      <View style={styles.buttons}>
        <OutlineButton label="Edit profile" onPress={onEdit} />
        <OutlineButton label="Share profile" onPress={onShare} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    height: 48,
    paddingHorizontal: Space.sm,
  },
  barRight: { flexDirection: "row", gap: 2 },
  barButton: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  header: { paddingHorizontal: Space.lg, paddingBottom: Space.lg, gap: Space.md },
  top: { flexDirection: "row", alignItems: "center", gap: Space.lg },
  identity: { flex: 1, gap: 2 },
  nameRow: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: Space.sm },
  shrink: { flexShrink: 1 },
  plan: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderRadius: BorderRadius.full,
    paddingHorizontal: Space.sm,
    paddingVertical: 2,
  },
  place: { flexDirection: "row", alignItems: "center", gap: 4 },
  community: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    maxWidth: "100%",
    gap: 4,
    marginTop: Space.xs,
    borderRadius: BorderRadius.full,
    paddingHorizontal: Space.sm,
    paddingVertical: 3,
  },
  stats: {
    flexDirection: "row",
    paddingVertical: Space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  stat: { flex: 1, alignItems: "center", gap: 2 },
  buttons: { flexDirection: "row", gap: Space.sm },
  button: {
    flex: 1,
    minHeight: 36,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderRadius: BorderRadius.full,
  },
  pressed: { opacity: 0.6 },
});
