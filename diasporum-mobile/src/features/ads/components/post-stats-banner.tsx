/**
 * PostStatsBanner — shows engagement stats on a user's own post and suggests
 * boosting it when it's doing well. Designed to sit below the post in the
 * detail screen or as a subtle inline card.
 *
 * Shows: views, reactions, shares.
 * Boost suggestion triggers when:
 *  - reactions >= 5 OR shares >= 2 (the post is getting organic engagement)
 *  - OR the user has no boosts yet (first-time nudge)
 */

import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";

import { ThemedText } from "@/components/themed-text";
import { Fonts } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";

interface Props {
  postId: string;
  postTitle?: string;
  reactionCount: number;
  commentCount: number;
  shareCount: number;
  communityName?: string;
  originCountryName?: string;
  currentCountryName?: string;
  /** Set to true if the user hasn't boosted anything yet, to show a first-time nudge. */
  firstTime?: boolean;
}

function compact(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, "")}K`;
  return String(n);
}

function StatChip({
  icon,
  value,
  label,
}: {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  value: number;
  label: string;
}) {
  const theme = useTheme();
  return (
    <View style={statStyles.chip} accessibilityLabel={`${value} ${label}`}>
      <Ionicons name={icon} size={15} color={theme.textSecondary} />
      <ThemedText style={statStyles.value}>{compact(value)}</ThemedText>
      <ThemedText style={TextStyles.caption} themeColor="textSecondary">
        {label}
      </ThemedText>
    </View>
  );
}

const statStyles = StyleSheet.create({
  chip: { flexDirection: "row", alignItems: "center", gap: 4 },
  value: { fontFamily: Fonts.semiBold, fontSize: 14, lineHeight: 18 },
});

export function PostStatsBanner({
  postId,
  postTitle,
  reactionCount,
  commentCount,
  shareCount,
  communityName,
  originCountryName,
  currentCountryName,
  firstTime = false,
}: Props) {
  const theme = useTheme();
  const doingWell = reactionCount >= 5 || shareCount >= 2;
  const showSuggestion = doingWell || firstTime;

  const openBoost = () => {
    const params = new URLSearchParams({ postId });
    if (postTitle) params.set("postTitle", postTitle);
    if (communityName) params.set("communityName", communityName);
    if (originCountryName) params.set("originCountry", originCountryName);
    if (currentCountryName) params.set("currentCountry", currentCountryName);
    router.push(`/(app)/ads/boost?${params.toString()}` as never);
  };

  return (
    <View style={[styles.root, { borderColor: theme.borderDefault }]}>
      {/* Stats row */}
      <View style={styles.stats}>
        <StatChip icon="heart" value={reactionCount} label="reactions" />
        <StatChip icon="chatbubble" value={commentCount} label="comments" />
        <StatChip icon="share-social" value={shareCount} label="shares" />
      </View>

      {/* Boost suggestion */}
      {showSuggestion ? (
        <Pressable
          onPress={openBoost}
          accessibilityRole="button"
          accessibilityLabel="Boost this post to reach more people"
          style={({ pressed }) => [
            styles.suggestion,
            { backgroundColor: theme.brandSubtle, borderColor: theme.brand },
            pressed && styles.pressed,
          ]}
        >
          <View style={[styles.boostIcon, { backgroundColor: theme.brand }]}>
            <Ionicons name="rocket" size={16} color={theme.textOnBrand} />
          </View>
          <View style={styles.suggestionText}>
            <ThemedText style={[TextStyles.name, { color: theme.brand }]}>
              {doingWell
                ? "This post is doing well — boost it!"
                : "Reach more people with a boost"}
            </ThemedText>
            <ThemedText style={TextStyles.caption} themeColor="textSecondary">
              {doingWell
                ? `${compact(reactionCount)} people reacted. Boost to reach thousands more.`
                : "Promote this post to other communities and countries."}
            </ThemedText>
          </View>
          <Ionicons name="chevron-forward" size={18} color={theme.brand} />
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    gap: Spacing.two + 4,
    paddingVertical: Spacing.three - 2,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  stats: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.three,
    paddingHorizontal: Spacing.three,
  },
  suggestion: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two + 4,
    marginHorizontal: Spacing.three,
    paddingVertical: Spacing.two + 4,
    paddingHorizontal: Spacing.three - 2,
    borderRadius: BorderRadius.lg,
    borderWidth: 1,
  },
  boostIcon: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  suggestionText: { flex: 1, gap: 2 },
  pressed: { opacity: 0.8, transform: [{ scale: 0.98 }] },
});
