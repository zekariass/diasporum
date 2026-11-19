/**
 * Profile content-section pieces — the "My X" section header and the media
 * grid tile. Loading / empty / error states use the shared RowSkeleton and
 * StateView from `@/shared/components/screen-states`.
 */

import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { BrandColors } from "@/shared/theme/colors";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { MediaImage } from "@/features/feed/components/media-image";
import type { FeedItem } from "@/features/feed/types/feed-types";

/** "My X" section title + optional count + optional See all link. */
export function SectionHeader({
  title,
  count,
  seeAllLabel,
  onSeeAll,
}: {
  title: string;
  count: number | null;
  seeAllLabel?: string;
  onSeeAll?: () => void;
}) {
  const theme = useTheme();
  return (
    <View style={styles.sectionHeader}>
      <ThemedText style={styles.sectionTitle} accessibilityRole="header">
        {title}
      </ThemedText>
      {count != null ? (
        <View
          style={[styles.countPill, { backgroundColor: theme.backgroundElement }]}
          accessibilityLabel={`${count} total`}
        >
          <ThemedText style={styles.sectionCount} themeColor="textSecondary">
            {count}
          </ThemedText>
        </View>
      ) : null}
      <View style={styles.flex} />
      {onSeeAll ? (
        <Pressable
          onPress={onSeeAll}
          accessibilityRole="button"
          accessibilityLabel={seeAllLabel ?? `See all ${title}`}
          style={({ pressed }) => [styles.seeAllBtn, pressed && styles.pressed]}
        >
          <ThemedText style={[styles.seeAll, { color: theme.primary }]}>
            See all
          </ThemedText>
        </Pressable>
      ) : null}
    </View>
  );
}

/** Square media tile for the Media tab grid — opens the owning post. */
export function MediaTile({
  post,
  mediaId,
  onPress,
}: {
  post: FeedItem;
  mediaId: string;
  onPress: () => void;
}) {
  const theme = useTheme();
  const multi = post.mediaIds.length > 1;
  const isVideo = post.contentType === "REEL";
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={isVideo ? "Open video post" : "Open post image"}
      style={({ pressed }) => [
        styles.tile,
        { backgroundColor: theme.backgroundElement },
        pressed && styles.tilePressed,
      ]}
    >
      <MediaImage mediaId={mediaId} style={styles.tileImage} />
      {multi || isVideo ? (
        <View style={styles.tileBadge}>
          <Ionicons
            name={isVideo ? "play" : "copy-outline"}
            size={13}
            color={BrandColors.white}
          />
        </View>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    paddingLeft: Spacing.three,
    paddingRight: Spacing.two,
    marginTop: Spacing.three,
    minHeight: 44,
  },
  sectionTitle: { fontSize: 16, fontWeight: "800", lineHeight: 22 },
  countPill: {
    minWidth: 24,
    paddingHorizontal: 7,
    paddingVertical: 1,
    borderRadius: BorderRadius.full,
    alignItems: "center",
  },
  sectionCount: { fontSize: 12, lineHeight: 18, fontWeight: "700" },
  seeAllBtn: {
    minHeight: 44,
    paddingHorizontal: Spacing.two,
    justifyContent: "center",
  },
  seeAll: { fontSize: 13, fontWeight: "700" },
  pressed: { opacity: 0.6 },

  tile: { flex: 1, aspectRatio: 1 },
  tilePressed: { opacity: 0.85 },
  tileImage: { width: "100%", aspectRatio: 1, borderRadius: 0 },
  tileBadge: {
    position: "absolute",
    top: 6,
    right: 6,
    backgroundColor: "rgba(0,0,0,0.55)",
    borderRadius: 10,
    padding: 3,
  },
});
