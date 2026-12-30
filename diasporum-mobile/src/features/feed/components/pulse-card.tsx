/**
 * PulseCard — "Community Pulse" member-discovery section in the home feed.
 * A post-style header (icon + name + refresh), a horizontally scrollable
 * rail of up to ten suggested-member chips (Threads "Suggested for you" style:
 * avatar, name, @username, linked origin→current country flags, and a
 * full-width Follow action), and a footer link to the people-discovery
 * screen. Renders nothing when the server has nobody to suggest.
 */

import React from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { Avatar } from "@/features/feed/components/avatar";
import { useCountry } from "@/features/feed/hooks/use-home-country";
import { CountryFlag } from "@/features/onboarding/components/country-picker-sheet";
import { useTheme } from "@/hooks/use-theme";
import { Spacing } from "@/shared/theme/spacing";
import type {
  CommunityPulse,
  PulseSuggestedMember,
} from "@/features/communities/types/community-types";

export interface PulseCardProps {
  pulse: CommunityPulse;
  /** Refresh-button spinner while a new draw is in flight. */
  refreshing?: boolean;
  /** Draw a different selection of suggested members. */
  onRefresh?: () => void;
  /** Follow-state for suggested members — optimistic set from the hook. */
  followedIds?: ReadonlySet<string>;
  /** Suggestion currently posting a follow request (spinner on its button). */
  followBusyId?: string | null;
  /** Toggle follow on a suggested member. */
  onFollow?: (userId: string) => void;
  /** Extra container style (Home lays the section out as a card). */
  style?: StyleProp<ViewStyle>;
}

function MemberChip({
  member,
  followed,
  busy,
  onFollow,
}: {
  member: PulseSuggestedMember;
  followed: boolean;
  busy: boolean;
  onFollow?: (userId: string) => void;
}) {
  const theme = useTheme();
  const router = useRouter();
  const { profile } = member;
  const name = profile.displayName?.trim() || profile.username || "Member";
  const handle = profile.username ? `@${profile.username}` : null;
  const origin = useCountry(profile.originCountryId ?? null);
  const current = useCountry(profile.currentCountryId ?? null);

  const openProfile = () => router.push(`/(app)/people/${profile.id}` as never);
  const label = followed ? "Following" : member.followsYou ? "Follow back" : "Follow";

  return (
    // Threads "Suggested for you" chip: centred avatar, name, @handle, the
    // member's origin→current country flags and a full-width follow button;
    // the whole chip opens the profile.
    <Pressable
      onPress={openProfile}
      style={({ pressed }) => [
        styles.chip,
        {
          backgroundColor: theme.backgroundElement,
          borderColor: theme.border,
        },
        pressed && styles.pressed,
      ]}
      accessibilityRole="button"
      accessibilityLabel={`View ${name}'s profile`}
      testID={`pulse-suggestion-${profile.id}`}
    >
      <Avatar
        name={name}
        mediaId={profile.avatarMediaId}
        userId={profile.id}
        size={72}
      />
      <ThemedText style={styles.chipName} numberOfLines={1}>
        {name}
      </ThemedText>
      {handle ? (
        <ThemedText
          style={styles.chipMeta}
          themeColor="textSecondary"
          numberOfLines={1}
        >
          {handle}
        </ThemedText>
      ) : null}
      {origin || current ? (
        <View
          style={styles.chipFlags}
          accessibilityLabel={`From ${origin?.name ?? "unknown"} to ${current?.name ?? "unknown"}`}
        >
          <CountryFlag emoji={origin?.flagEmoji} size={18} />
          <CountryFlag emoji={current?.flagEmoji} size={18} />
        </View>
      ) : null}

      {onFollow != null ? (
        <Pressable
          onPress={() => onFollow(profile.id)}
          disabled={busy}
          hitSlop={6}
          style={({ pressed }) => [
            styles.followBtn,
            followed
              ? { backgroundColor: "transparent", borderColor: theme.border }
              : { backgroundColor: theme.brandSubtle, borderColor: theme.brandSubtle },
            pressed && styles.pressed,
          ]}
          accessibilityRole="button"
          accessibilityLabel={`${label} ${name}`}
          testID={`pulse-follow-${profile.id}`}
        >
          {busy ? (
            <ActivityIndicator size="small" color={theme.brand} />
          ) : (
            <>
              <Ionicons
                name={followed ? "checkmark" : "person-add-outline"}
                size={14}
                color={followed ? theme.textSecondary : theme.brand}
              />
              <ThemedText
                style={[
                  styles.followLabel,
                  { color: followed ? theme.textSecondary : theme.brand },
                ]}
              >
                {label}
              </ThemedText>
            </>
          )}
        </Pressable>
      ) : null}
    </Pressable>
  );
}

export function PulseCard({
  pulse,
  refreshing = false,
  onRefresh,
  followedIds,
  followBusyId,
  onFollow,
  style,
}: PulseCardProps) {
  const theme = useTheme();
  const router = useRouter();

  if (pulse.suggestedMembers.length === 0) return null;

  return (
    // Plain feed section — no card chrome; a hairline bottom border separates
    // it from the next row exactly like a post does.
    <View
      style={[
        styles.section,
        { backgroundColor: theme.background, borderBottomColor: theme.border },
        style,
      ]}
      testID="pulse-card"
    >
      <View style={styles.header}>
        <View style={[styles.headerIcon, { backgroundColor: theme.brandSubtle }]}>
          <Ionicons name="people" size={22} color={theme.brand} />
        </View>
        <View style={styles.headerCopy}>
          <ThemedText style={styles.headerTitle}>Community Pulse</ThemedText>
          <ThemedText style={styles.headerSubtitle} themeColor="textSecondary">
            Meet new people in your community
          </ThemedText>
        </View>
        {onRefresh != null ? (
          <Pressable
            onPress={onRefresh}
            disabled={refreshing}
            hitSlop={8}
            style={({ pressed }) => pressed && styles.pressed}
            accessibilityRole="button"
            accessibilityLabel="Show different members"
            testID="pulse-refresh"
          >
            {refreshing ? (
              <ActivityIndicator size="small" color={theme.brand} />
            ) : (
              <Ionicons name="refresh" size={20} color={theme.brand} />
            )}
          </Pressable>
        ) : null}
      </View>

      <ScrollView
        // A new selection starts from its first member again.
        key={pulse.suggestedMembers.map((m) => m.profile.id).join()}
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.chips}
        testID="pulse-members"
      >
        {pulse.suggestedMembers.map((m) => (
          <MemberChip
            key={m.profile.id}
            member={m}
            followed={followedIds?.has(m.profile.id) ?? false}
            busy={followBusyId === m.profile.id}
            onFollow={onFollow}
          />
        ))}
        <Pressable
          onPress={() => router.push("/(app)/people" as never)}
          style={({ pressed }) => [styles.discover, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel="Discover more people"
          testID="pulse-discover"
        >
          <View
            style={[styles.discoverIcon, { backgroundColor: theme.brandSubtle }]}
          >
            <Ionicons name="arrow-forward" size={22} color={theme.brand} />
          </View>
          <ThemedText style={[styles.discoverLabel, { color: theme.brand }]}>
            Discover
          </ThemedText>
        </Pressable>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    paddingTop: 12,
    paddingBottom: 10,
    borderBottomWidth: StyleSheet.hairlineWidth * 1.5,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    paddingHorizontal: Spacing.two,
    paddingBottom: Spacing.two,
  },
  headerIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  headerCopy: { flex: 1, minWidth: 0, gap: 2 },
  headerTitle: { fontSize: 17, fontWeight: "700", lineHeight: 21 },
  headerSubtitle: { fontSize: 13, lineHeight: 16 },
  chips: {
    gap: Spacing.two,
    paddingTop: Spacing.two,
    paddingHorizontal: Spacing.two,
  },
  chip: {
    width: 140,
    alignItems: "center",
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 10,
    paddingTop: 14,
    paddingBottom: 12,
  },
  chipName: {
    fontSize: 15,
    fontWeight: "700",
    lineHeight: 19,
    textAlign: "center",
    marginTop: 8,
  },
  chipMeta: { fontSize: 12, lineHeight: 15, textAlign: "center", marginTop: 2 },
  chipFlags: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginTop: 4,
  },
  followBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    alignSelf: "stretch",
    marginTop: 10,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  followLabel: { fontSize: 14, fontWeight: "600", lineHeight: 17 },
  discover: {
    width: 76,
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  discoverIcon: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: "center",
    justifyContent: "center",
  },
  discoverLabel: { fontSize: 12, fontWeight: "600", lineHeight: 15 },
  pressed: { opacity: 0.65 },
});
