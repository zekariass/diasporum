/**
 * One person in the two-column discovery grid: their main photo (or the
 * avatar while photos are private) with name, age and place over a soft
 * scrim, a facts line and blurb underneath, then Not interested and Like.
 * Tapping the photo opens the profile; the photo-count pill opens the media.
 */
import React from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { RoundIconButton } from "@/shared/components/concept-kit";
import { BorderRadius, Elevation, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import type { PublicMatchmakingProfile } from "../types/matchmaking-types";
import { blurbOf, factsLabel, factsLine, nameWithAge, placeOf } from "../utils/person-meta";
import { DatingAvatar } from "./dating-avatar";
import { PresenceBadge } from "./presence-badge";
import { visibleMedia } from "./profile-media-viewer";

function CardPhoto({ profile }: { profile: PublicMatchmakingProfile }) {
  const theme = useTheme();
  // Remembered by URL, so a refreshed (re-signed) photo gets another try.
  const [failed, setFailed] = React.useState<string | null>(null);
  const photo = profile.photoUrl && failed !== profile.photoUrl ? profile.photoUrl : null;
  if (photo) {
    return (
      <Image
        source={{ uri: photo }}
        style={styles.fill}
        contentFit="cover"
        transition={150}
        cachePolicy="memory-disk"
        recyclingKey={photo}
        onError={() => setFailed(photo)}
        accessibilityLabel={`${profile.displayName} profile photo`}
      />
    );
  }
  return (
    <View style={[styles.fill, styles.avatarFill, { backgroundColor: theme.brandSubtle }]}>
      <DatingAvatar avatarKey={profile.avatarKey} name={profile.displayName} size={88} />
    </View>
  );
}

export function CandidateCard({
  profile,
  width,
  liked = false,
  likeLabel = "Like",
  busy = false,
  disabled = false,
  onOpen,
  onOpenMedia,
  onToggleLike,
  onPass,
  onMore,
}: {
  profile: PublicMatchmakingProfile;
  width: number;
  liked?: boolean;
  /** "Like", or "Like back" for someone who already likes the viewer. */
  likeLabel?: string;
  busy?: boolean;
  disabled?: boolean;
  onOpen: (profile: PublicMatchmakingProfile) => void;
  /** Opens the photos and videos at full size. */
  onOpenMedia: (profile: PublicMatchmakingProfile, index: number) => void;
  onToggleLike: (profile: PublicMatchmakingProfile) => void;
  /** Hidden while liked: a like is taken back instead. */
  onPass?: (profile: PublicMatchmakingProfile) => void;
  onMore: (profile: PublicMatchmakingProfile) => void;
}) {
  const theme = useTheme();
  const name = profile.displayName;
  const media = visibleMedia(profile);
  const place = placeOf(profile);
  const facts = factsLine(profile);
  const blurb = blurbOf(profile);
  const likeColor = liked ? theme.textBrand : theme.textOnBrand;
  return (
    <View
      style={[
        styles.card,
        { width, backgroundColor: theme.surfaceRaised, borderColor: theme.borderSubtle },
        Elevation[1],
      ]}
    >
      <Pressable
        onPress={() => onOpen(profile)}
        accessibilityRole="button"
        accessibilityLabel={`View ${name}'s profile`}
        // The photo button swallows the name, age, place and verified mark
        // drawn over it, so a screen reader hears them here.
        accessibilityHint={[
          nameWithAge(profile),
          place,
          profile.verificationStatus === "VERIFIED" ? "verified" : null,
        ].filter(Boolean).join(", ")}
        style={({ pressed }) => [styles.photo, pressed && styles.pressed]}
      >
        <CardPhoto profile={profile} />
        <LinearGradient
          colors={["transparent", theme.mediaScrim, theme.mediaScrimStrong]}
          locations={[0.45, 0.75, 1]}
          style={styles.scrim}
          pointerEvents="none"
        />
        <View style={styles.photoInfo} pointerEvents="none">
          <PresenceBadge online={profile.online} lastActiveAt={profile.lastActiveAt} />
          <View style={styles.nameRow}>
            <ThemedText
              style={[TextStyles.headline, styles.name, { color: theme.staticWhite }]}
              numberOfLines={2}
            >
              {nameWithAge(profile)}
            </ThemedText>
            {profile.verificationStatus === "VERIFIED" ? (
              <Ionicons
                name="checkmark-circle"
                size={16}
                color={theme.staticWhite}
                accessibilityLabel="Verified"
              />
            ) : null}
          </View>
          {place ? (
            <ThemedText
              style={[TextStyles.caption, { color: theme.staticWhite }]}
              numberOfLines={1}
            >
              {place}
            </ThemedText>
          ) : null}
        </View>
      </Pressable>

      <View style={styles.topRow} pointerEvents="box-none">
        {media.length > 0 ? (
          <Pressable
            onPress={() => onOpenMedia(profile, 0)}
            accessibilityRole="imagebutton"
            accessibilityLabel={`Open ${name}'s photos, ${media.length}`}
            hitSlop={6}
            style={({ pressed }) => [
              styles.pill,
              { backgroundColor: theme.mediaScrim },
              pressed && styles.pressed,
            ]}
          >
            <Ionicons name="images-outline" size={13} color={theme.staticWhite} />
            <ThemedText style={[TextStyles.badge, { color: theme.staticWhite }]}>
              {media.length}
            </ThemedText>
          </Pressable>
        ) : profile.hasHiddenPhotos ? (
          <View style={[styles.pill, { backgroundColor: theme.mediaScrim }]}>
            <Ionicons name="lock-closed" size={12} color={theme.staticWhite} />
            <ThemedText style={[TextStyles.badge, { color: theme.staticWhite }]}>
              Private photos
            </ThemedText>
          </View>
        ) : (
          <View />
        )}
        <RoundIconButton
          icon="ellipsis-horizontal"
          label={`More options for ${name}`}
          variant="overlay"
          size={32}
          disabled={disabled}
          onPress={() => onMore(profile)}
        />
      </View>

      <View style={styles.body}>
        {facts || blurb ? (
          <View style={styles.copy}>
            {facts ? (
              <ThemedText
                style={TextStyles.labelSmall}
                numberOfLines={1}
                accessibilityLabel={factsLabel(profile) ?? undefined}
              >
                {facts}
              </ThemedText>
            ) : null}
            {blurb ? (
              <ThemedText style={TextStyles.caption} themeColor="textSecondary" numberOfLines={2}>
                {blurb}
              </ThemedText>
            ) : null}
          </View>
        ) : null}
        <View style={styles.actions}>
          {onPass && !liked ? (
            <RoundIconButton
              icon="close"
              label={`Not interested in ${name}`}
              size={38}
              disabled={disabled || busy}
              onPress={() => onPass(profile)}
            />
          ) : null}
          <Pressable
            onPress={() => onToggleLike(profile)}
            disabled={disabled || busy}
            hitSlop={4}
            accessibilityRole="button"
            accessibilityLabel={liked ? `Cancel like to ${name}` : `${likeLabel} ${name}`}
            accessibilityState={{ disabled: disabled || busy, busy, selected: liked }}
            style={({ pressed }) => [
              styles.like,
              liked
                ? { backgroundColor: theme.brandSubtle }
                : { backgroundColor: theme.brand },
              (pressed || ((disabled || busy) && !liked)) && styles.pressed,
            ]}
          >
            {busy ? (
              <ActivityIndicator size="small" color={likeColor} />
            ) : (
              <>
                <Ionicons name={liked ? "heart" : "heart-outline"} size={16} color={likeColor} />
                <ThemedText style={[TextStyles.buttonSmall, { color: likeColor }]} numberOfLines={1}>
                  {liked ? "Liked" : likeLabel}
                </ThemedText>
              </>
            )}
          </Pressable>
        </View>
      </View>
    </View>
  );
}

/** Placeholder cards while the grid loads. */
export function CandidateCardSkeleton({ width }: { width: number }) {
  const theme = useTheme();
  const block = { backgroundColor: theme.selected };
  return (
    <View accessible accessibilityLabel="Loading people" style={styles.skeletonGrid}>
      {[0, 1, 2, 3].map((key) => (
        <View
          key={key}
          style={[styles.card, { width, backgroundColor: theme.surfaceRaised, borderColor: theme.borderSubtle }]}
        >
          <View style={[styles.photo, block]} />
          <View style={styles.body}>
            <View style={[styles.skeletonLine, block, { width: "70%" }]} />
            <View style={[styles.skeletonLine, block, { width: "45%" }]} />
            <View style={[styles.skeletonButton, block]} />
          </View>
        </View>
      ))}
    </View>
  );
}

export const GRID_GAP = Spacing.two + 4;
const CARD_RADIUS = BorderRadius.lg + 4;

const styles = StyleSheet.create({
  // No overflow clip on the card itself: on iOS it would also clip the
  // shadow. Only the photo bleeds to the edge, so it rounds its own corners.
  card: {
    borderRadius: CARD_RADIUS,
    borderWidth: StyleSheet.hairlineWidth,
  },
  pressed: { opacity: 0.8 },
  photo: {
    width: "100%",
    aspectRatio: 3 / 4,
    overflow: "hidden",
    borderTopLeftRadius: CARD_RADIUS,
    borderTopRightRadius: CARD_RADIUS,
  },
  fill: { width: "100%", height: "100%" },
  avatarFill: { alignItems: "center", justifyContent: "center" },
  scrim: { position: "absolute", left: 0, right: 0, bottom: 0, height: "60%" },
  photoInfo: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    padding: Spacing.two + 2,
    gap: 2,
    alignItems: "flex-start",
  },
  nameRow: { flexDirection: "row", alignItems: "center", gap: 4 },
  name: { flexShrink: 1 },
  topRow: {
    position: "absolute",
    top: Spacing.two,
    left: Spacing.two,
    right: Spacing.two,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: Spacing.two,
    paddingVertical: 4,
    borderRadius: BorderRadius.full,
  },
  body: { padding: Spacing.two + 2, gap: Spacing.two, flexGrow: 1, justifyContent: "space-between" },
  copy: { gap: 2 },
  actions: { flexDirection: "row", alignItems: "center", gap: Spacing.two },
  like: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    minHeight: 38,
    paddingHorizontal: Spacing.two,
    borderRadius: BorderRadius.full,
  },
  skeletonGrid: { flexDirection: "row", flexWrap: "wrap", gap: GRID_GAP },
  skeletonLine: { height: 12, borderRadius: 6 },
  skeletonButton: { height: 38, borderRadius: BorderRadius.full },
});
