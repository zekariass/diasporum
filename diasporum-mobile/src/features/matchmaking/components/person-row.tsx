/**
 * One person in a dating list: round picture on the left; name with the main
 * action, facts, bio and up to three photo tiles on the right. While photos are
 * private the avatar stands in and the tiles are left out.
 */
import React from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { Image } from "expo-image";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { blackAlpha, StaticColors } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import type { PublicMatchmakingProfile } from "../types/matchmaking-types";
import { blurbOf, metaLabel, metaLine } from "../utils/person-meta";
import { DatingAvatar } from "./dating-avatar";
import { visibleMedia } from "./profile-media-viewer";
import { VideoThumbnail } from "./video-thumbnail";

const AVATAR = 72;
const TILES = 3;

function Tiles({
  profile,
  onOpen,
}: {
  profile: PublicMatchmakingProfile;
  onOpen: (index: number) => void;
}) {
  const name = profile.displayName;
  const visible = visibleMedia(profile);
  if (visible.length === 0) return null;
  const shown = visible.slice(0, TILES);
  const more = visible.length - shown.length;
  return (
    <View style={styles.tiles}>
      {shown.map((item, index) => {
        const label = `${name} ${item.kind === "VIDEO" ? "video" : "photo"} ${index + 1} of ${visible.length}`;
        return (
          <Pressable
            key={item.url}
            onPress={() => onOpen(index)}
            accessibilityRole="imagebutton"
            accessibilityLabel={label}
            style={({ pressed }) => [styles.tile, pressed && styles.pressed]}
          >
            {item.kind === "VIDEO" ? (
              <VideoThumbnail uri={item.url} />
            ) : (
              <Image
                source={{ uri: item.url }}
                style={styles.fill}
                contentFit="cover"
                transition={150}
                cachePolicy="memory-disk"
                recyclingKey={item.url}
              />
            )}
            {more > 0 && index === shown.length - 1 ? (
              <View style={styles.more}>
                <ThemedText style={[TextStyles.headline, styles.moreText]}>
                  +{more}
                </ThemedText>
              </View>
            ) : null}
          </Pressable>
        );
      })}
      {/* Keeps one or two tiles the same size as three. */}
      {Array.from({ length: TILES - shown.length }, (_, index) => (
        <View key={index} style={styles.tileSpacer} />
      ))}
    </View>
  );
}

export function PersonRow({
  profile,
  liked = false,
  likeLabel = "Like",
  busy = false,
  disabled = false,
  onOpen,
  onOpenMedia,
  onToggleLike,
  onMore,
}: {
  profile: PublicMatchmakingProfile;
  liked?: boolean;
  /** "Like", or "Like back" for someone who already likes the viewer. */
  likeLabel?: string;
  busy?: boolean;
  disabled?: boolean;
  onOpen: (profile: PublicMatchmakingProfile) => void;
  /** Opens the tapped photo or video at full size. */
  onOpenMedia: (profile: PublicMatchmakingProfile, index: number) => void;
  onToggleLike: (profile: PublicMatchmakingProfile) => void;
  onMore?: (profile: PublicMatchmakingProfile) => void;
}) {
  const theme = useTheme();
  const name = profile.displayName;
  const meta = metaLine(profile);
  const blurb = blurbOf(profile);
  const open = () => onOpen(profile);
  const likeColor = liked ? theme.textSecondary : theme.textOnBrand;
  return (
    <View style={[styles.row, { borderBottomColor: theme.borderSubtle }]}>
      <Pressable
        onPress={open}
        accessibilityRole="button"
        accessibilityLabel={`View ${name}'s profile`}
      >
        <DatingAvatar
          photoUrl={profile.photoUrl}
          avatarKey={profile.avatarKey}
          name={name}
          size={AVATAR}
          online={profile.online}
        />
      </Pressable>
      <View style={styles.body}>
        <View style={styles.top}>
          {/* Not accessible itself, so its text is read line by line. */}
          <Pressable onPress={open} accessible={false} style={styles.nameWrap}>
            <ThemedText
              style={[TextStyles.headline, styles.name]}
              numberOfLines={1}
            >
              {name}
            </ThemedText>
            {profile.verificationStatus === "VERIFIED" ? (
              <Ionicons
                name="checkmark-circle"
                size={16}
                color={theme.brand}
                accessibilityLabel="Verified"
              />
            ) : null}
          </Pressable>
          <Pressable
            onPress={() => onToggleLike(profile)}
            disabled={disabled || busy}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel={
              liked ? `Cancel like to ${name}` : `${likeLabel} ${name}`
            }
            accessibilityState={{ disabled: disabled || busy, busy, selected: liked }}
            style={({ pressed }) => [
              styles.like,
              liked
                ? { borderColor: theme.borderStrong }
                : { backgroundColor: theme.brand, borderColor: theme.brand },
              pressed && styles.pressed,
            ]}
          >
            {busy ? (
              <ActivityIndicator size="small" color={likeColor} />
            ) : (
              <>
                <Ionicons
                  name={liked ? "heart" : "heart-outline"}
                  size={15}
                  color={liked ? theme.brand : likeColor}
                />
                <ThemedText style={[TextStyles.buttonSmall, { color: likeColor }]}>
                  {liked ? "Liked" : likeLabel}
                </ThemedText>
              </>
            )}
          </Pressable>
          {onMore ? (
            <Pressable
              onPress={() => onMore(profile)}
              disabled={disabled}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={`More options for ${name}`}
              style={({ pressed }) => [styles.moreButton, pressed && styles.pressed]}
            >
              <Ionicons
                name="ellipsis-vertical"
                size={18}
                color={theme.textSecondary}
              />
            </Pressable>
          ) : null}
        </View>
        <Pressable onPress={open} accessible={false} style={styles.copy}>
          {meta ? (
            <ThemedText
              style={TextStyles.name}
              numberOfLines={1}
              accessibilityLabel={metaLabel(profile)}
            >
              {meta}
            </ThemedText>
          ) : null}
          {blurb ? (
            <ThemedText
              style={TextStyles.secondary}
              themeColor="textSecondary"
              numberOfLines={2}
            >
              {blurb}
            </ThemedText>
          ) : null}
          {profile.hasHiddenPhotos ? (
            <View style={styles.hidden}>
              <Ionicons
                name="lock-closed-outline"
                size={13}
                color={theme.textSecondary}
              />
              <ThemedText style={TextStyles.caption} themeColor="textSecondary">
                Private photos
              </ThemedText>
            </View>
          ) : null}
        </Pressable>
        <Tiles
          profile={profile}
          onOpen={(index) => onOpenMedia(profile, index)}
        />
      </View>
    </View>
  );
}

/** Placeholder rows while a list loads. */
export function PersonRowSkeleton() {
  const theme = useTheme();
  const block = { backgroundColor: theme.backgroundElement };
  return (
    <View accessibilityLabel="Loading people" accessible>
      {[0, 1, 2, 3, 4].map((row) => (
        <View
          key={row}
          style={[styles.row, { borderBottomColor: theme.borderSubtle }]}
        >
          <View style={[styles.skeletonAvatar, block]} />
          <View style={[styles.body, styles.skeletonBody]}>
            <View style={[styles.skeletonLine, block, { width: "45%" }]} />
            <View style={[styles.skeletonLine, block, { width: "80%" }]} />
            <View style={[styles.skeletonLine, block, { width: "65%" }]} />
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    gap: 12,
    paddingHorizontal: Spacing.three,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  body: { flex: 1, gap: 4 },
  top: { flexDirection: "row", alignItems: "center", gap: Spacing.two },
  nameWrap: { flex: 1, flexDirection: "row", alignItems: "center", gap: 4 },
  name: { flexShrink: 1 },
  like: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    minWidth: 78,
    minHeight: 34,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderRadius: BorderRadius.full,
  },
  moreButton: { width: 24, height: 34, alignItems: "center", justifyContent: "center" },
  pressed: { opacity: 0.65 },
  copy: { gap: 4 },
  hidden: { flexDirection: "row", alignItems: "center", gap: 4 },
  tiles: { flexDirection: "row", gap: 6, marginTop: 6 },
  tile: {
    flex: 1,
    aspectRatio: 1,
    borderRadius: BorderRadius.md,
    overflow: "hidden",
  },
  tileSpacer: { flex: 1 },
  fill: { width: "100%", height: "100%" },
  more: {
    ...StyleSheet.absoluteFill,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: blackAlpha(0.5),
  },
  moreText: { color: StaticColors.white },
  skeletonAvatar: { width: AVATAR, height: AVATAR, borderRadius: AVATAR / 2 },
  skeletonBody: { gap: 10, paddingTop: 8 },
  skeletonLine: { height: 14, borderRadius: 7 },
});
