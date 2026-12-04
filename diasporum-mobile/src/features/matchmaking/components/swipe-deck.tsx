/**
 * SwipeDeck — one immersive portrait profile card at a time. Horizontal drags
 * own the card (left = pass, right = like); tapping cycles through the
 * member's authorised photos; the info control opens the full profile —
 * including safety options — on its own route.
 */

import React, { useMemo } from "react";
import {
  ActivityIndicator,
  Animated,
  PanResponder,
  Pressable,
  StyleSheet,
  View,
} from "react-native";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { EDUCATION, optionLabel } from "../types/matchmaking-options";
import type {
  PublicMatchmakingProfile,
  SwipeAction,
} from "../types/matchmaking-types";
import { PresenceBadge } from "./presence-badge";
import { useThemedStyles } from '@/hooks/use-themed-styles';
import { StaticColors, blackAlpha, whiteAlpha, type ThemeTokens } from '@/constants/theme';

const SWIPE_FRACTION = 0.28;
const VELOCITY_FLING = 0.7;

function DeckCardContent({
  profile,
  photoIndex,
}: {
  profile: PublicMatchmakingProfile;
  /** Set on the interactive top card — enables the photo counter. */
  photoIndex?: number;
}) {
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  const [failedPhoto, setFailedPhoto] = React.useState<string | null>(null);
  const photos = (profile.photos ?? []).filter((p) => p.url);
  const activeUrl = photos[photoIndex ?? 0]?.url ?? profile.photoUrl;
  const photoCount = photos.length || (profile.photoUrl ? 1 : 0);
  const showCounter = photoIndex != null && photoCount > 1;
  const education = optionLabel(profile.educationLevel, EDUCATION, "");
  const facts: { icon: keyof typeof Ionicons.glyphMap; value: string }[] = [];
  if (profile.occupation)
    facts.push({ icon: "briefcase-outline", value: profile.occupation });
  if (education && education !== "Prefer not to say")
    facts.push({ icon: "school-outline", value: education });

  return (
    <View
      style={[
        styles.cardInner,
        { backgroundColor: theme.backgroundElement, borderColor: theme.border },
      ]}
    >
      {activeUrl && failedPhoto !== activeUrl ? (
        <Image
          source={{ uri: activeUrl }}
          style={styles.cardPhoto}
          contentFit="cover"
          onError={() => setFailedPhoto(activeUrl)}
          transition={180}
          cachePolicy="memory-disk"
          accessibilityLabel={
            photos.length > 1
              ? `${profile.displayName} profile photo ${(photoIndex ?? 0) + 1} of ${photos.length}`
              : `${profile.displayName} profile photo`
          }
        />
      ) : (
        <View
          style={[
            styles.cardPhoto,
            styles.photoFallback,
            { backgroundColor: theme.primarySurface },
          ]}
          accessibilityLabel={`${profile.displayName} photo hidden`}
        >
          <View
            style={[
              styles.fallbackIcon,
              { backgroundColor: theme.backgroundElement },
            ]}
          >
            <Ionicons name="person" size={72} color={theme.primary} />
          </View>
          <ThemedText themeColor="textSecondary">Photo kept private</ThemedText>
        </View>
      )}
      <View style={styles.presenceSlot} pointerEvents="none">
        <PresenceBadge
          online={profile.online}
          lastActiveAt={profile.lastActiveAt}
        />
      </View>
      {showCounter ? (
        <View
          style={styles.photoCounter}
          pointerEvents="none"
          accessibilityLabel={`Photo ${(photoIndex ?? 0) + 1} of ${photos.length}`}
        >
          <ThemedText style={styles.photoCounterText}>
            {(photoIndex ?? 0) + 1}/{photos.length}
          </ThemedText>
        </View>
      ) : null}
      {profile.photos?.some((photo) => photo.rendition === "BLURRED") ? (
        <View style={styles.lockSlot} pointerEvents="none" testID="photos-locked-pill">
          <View style={styles.lockPill}>
            <Ionicons name="lock-closed-outline" size={14} color={StaticColors.white} />
            <ThemedText style={styles.lockText}>Photos unlock when you both match</ThemedText>
          </View>
        </View>
      ) : null}
      <LinearGradient
        colors={[StaticColors.transparent, blackAlpha(0.48), blackAlpha(0.94)]}
        locations={[0, 0.5, 1]}
        style={styles.cardScrim}
        pointerEvents="none"
      />
      <View style={styles.cardInfo} pointerEvents="none">
        <View style={styles.nameRow}>
          <ThemedText style={styles.cardName} numberOfLines={1}>
            {profile.displayName}
            {profile.age ? `, ${profile.age}` : ""}
          </ThemedText>
          {profile.verificationStatus === "VERIFIED" ? (
            <Ionicons
              name="checkmark-circle"
              size={23}
              color={theme.categoryServices}
              accessibilityLabel="Verified"
            />
          ) : null}
        </View>
        {profile.publicLocation ? (
          <View style={styles.locationRow}>
            <Ionicons
              name="location-sharp"
              size={15}
              color={whiteAlpha(0.88)}
            />
            <ThemedText style={styles.cardSub} numberOfLines={1}>
              {profile.publicLocation}
            </ThemedText>
          </View>
        ) : null}
        {facts.length ? (
          <View style={styles.factRow}>
            {facts.map((fact) => (
              <View key={fact.icon} style={styles.factItem}>
                <Ionicons
                  name={fact.icon}
                  size={15}
                  color={whiteAlpha(0.88)}
                />
                <ThemedText
                  style={styles.factText}
                  numberOfLines={1}
                  ellipsizeMode="tail"
                >
                  {fact.value}
                </ThemedText>
              </View>
            ))}
          </View>
        ) : null}
      </View>
    </View>
  );
}

/** Imperative deck controls — lets the decision buttons trigger the same fly-out animation as a drag. */
export interface SwipeDeckHandle {
  /** Flies the top card off-screen; +1 right (like), -1 left (pass). */
  flyOut: (direction: 1 | -1) => void;
}

export const SwipeDeck = React.forwardRef<
  SwipeDeckHandle,
  {
    items: PublicMatchmakingProfile[];
    acting: boolean;
    onSwipe: (
      profile: PublicMatchmakingProfile,
      action: SwipeAction,
    ) => Promise<void> | void;
    /**
     * Set after a successful rewind — the restored card slides back in from
     * this edge: "left" for a rewound pass, "right" for a rewound like.
     */
    rewindDirection?: "left" | "right" | null;
    /** Invoked once the rewind entry animation has played. */
    onRewindConsumed?: () => void;
    empty?: React.ReactNode;
  }
>(function SwipeDeck(
  { items, acting, onSwipe, rewindDirection, onRewindConsumed, empty },
  ref,
) {
  const theme = useTheme();
  const styles = useThemedStyles(createStyles);
  const [position] = React.useState(() => new Animated.ValueXY());
  const flyingRef = React.useRef(false);
  const [flying, setFlying] = React.useState(false);
  const [photoIndex, setPhotoIndex] = React.useState(0);
  const topItem = items[0];
  const nextItem = items[1];
  // Reset the gallery position when the top card changes (render-time sync).
  const [photoOwner, setPhotoOwner] = React.useState(topItem?.userId);
  if (topItem?.userId !== photoOwner) {
    setPhotoOwner(topItem?.userId);
    setPhotoIndex(0);
  }
  // Armed when a rewind succeeds — plays when the restored card actually
  // becomes the top card (page refresh is async).
  const pendingRewind = React.useRef<"left" | "right" | null>(null);
  React.useEffect(() => {
    if (rewindDirection) pendingRewind.current = rewindDirection;
  }, [rewindDirection]);
  const mounted = React.useRef(true);
  React.useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      position.stopAnimation();
    };
  }, [position]);
  const latest = React.useRef({ topItem, acting, onSwipe });
  const [width, setWidth] = React.useState(0);
  const threshold = width * SWIPE_FRACTION;

  React.useEffect(() => {
    latest.current = { topItem, acting, onSwipe };
  });

  const openProfile = React.useCallback(() => {
    const target = latest.current.topItem;
    if (target) {
      router.push(`/(app)/matchmaking/profile/${target.userId}` as never);
    }
  }, []);

  const photoCount = (topItem?.photos ?? []).filter((p) => p.url).length;
  // Tapping the card cycles through the member's photos; single-photo
  // members keep the previous behavior (open the full profile).
  const onTapCard = React.useCallback(() => {
    if (photoCount > 1) setPhotoIndex((index) => (index + 1) % photoCount);
    else openProfile();
  }, [openProfile, photoCount]);

  const fly = React.useCallback(
    (direction: 1 | -1) => {
      const {
        topItem: target,
        acting: busy,
        onSwipe: send,
      } = latest.current;
      if (!target || busy || flyingRef.current) return;
      pendingRewind.current = null;
      flyingRef.current = true;
      setFlying(true);
      const w = Math.max(width, 1);
      const finish = () => {
        position.stopAnimation();
        position.setValue({ x: 0, y: 0 });
        flyingRef.current = false;
        if (mounted.current) setFlying(false);
      };
      Animated.timing(position, {
        toValue: { x: direction * (w + 160), y: 24 },
        duration: 230,
        useNativeDriver: true,
      }).start(({ finished }) => {
        // If the request outlives the animation, keep the card parked
        // off-screen until the swipe resolves.
        if (finished && mounted.current && flyingRef.current) {
          position.setValue({ x: direction * (w + 160), y: 24 });
        }
      });
      // Fire the swipe alongside the exit animation — the request being
      // in-flight while the card slides away keeps the action responsive.
      void (async () => {
        try {
          await send(target, direction === 1 ? "LIKE" : "PASS");
        } finally {
          finish();
        }
      })();
    },
    [position, width],
  );

  // The decision buttons reuse the same fly-out animation as a drag.
  React.useImperativeHandle(
    ref,
    () => ({ flyOut: (direction: 1 | -1) => fly(direction) }),
    [fly],
  );

  // When the rewound card lands on top, slide it back in from the edge it
  // left through: passes exit left, likes exit right.
  React.useEffect(() => {
    const from = pendingRewind.current;
    if (!from || !topItem || !width) return;
    pendingRewind.current = null;
    position.setValue({
      x: from === "left" ? -(width + 160) : width + 160,
      y: 24,
    });
    Animated.spring(position, {
      toValue: { x: 0, y: 0 },
      useNativeDriver: true,
      friction: 7,
      tension: 55,
    }).start();
    onRewindConsumed?.();
    // Only top-card identity changes may trigger the return animation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [topItem?.userId, width]);

  const shouldMove = React.useCallback(
    (_e: unknown, g: { dx: number; dy: number }) =>
      !latest.current.acting &&
      !flyingRef.current &&
      Math.abs(g.dx) > 10 &&
      Math.abs(g.dx) > Math.abs(g.dy) * 1.3,
    [],
  );
  const onMove = useMemo(
    () =>
      Animated.event([null, { dx: position.x, dy: position.y }], {
        useNativeDriver: false,
      }),
    [position],
  );
  const onRelease = React.useCallback(
    (_e: unknown, g: { dx: number; vx: number }) => {
      const t = threshold;
      if (g.dx > t || (g.dx > 20 && g.vx > VELOCITY_FLING)) {
        fly(1);
      } else if (g.dx < -t || (g.dx < -20 && g.vx < -VELOCITY_FLING)) {
        fly(-1);
      } else {
        Animated.spring(position, {
          toValue: { x: 0, y: 0 },
          useNativeDriver: true,
          friction: 6,
          tension: 60,
        }).start();
      }
    },
    [fly, position, threshold],
  );

  const responder = useMemo(
    () =>
      // eslint-disable-next-line react-hooks/refs -- handlers read latest.current only at event time
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponder: shouldMove,
        onPanResponderMove: onMove,
        onPanResponderRelease: onRelease,
        onPanResponderTerminate: () => {
          if (!flyingRef.current) position.setValue({ x: 0, y: 0 });
        },
      }),
    [shouldMove, onMove, onRelease, position],
  );

  const rotate = position.x.interpolate({
    inputRange: [-width / 2 || -200, 0, width / 2 || 200],
    outputRange: ["-10deg", "0deg", "10deg"],
    extrapolate: "clamp",
  });
  const likeOpacity = position.x.interpolate({
    inputRange: [0, threshold * 0.35, threshold || 1],
    outputRange: [0, 0.4, 1],
    extrapolate: "clamp",
  });
  const passOpacity = position.x.interpolate({
    inputRange: [-(threshold || 1), -threshold * 0.35, 0],
    outputRange: [1, 0.4, 0],
    extrapolate: "clamp",
  });
  const deckProgress = position.x.interpolate({
    inputRange: [-(threshold || 1), 0, threshold || 1],
    outputRange: [1, 0, 1],
    extrapolate: "clamp",
  });
  const nextScale = deckProgress.interpolate({
    inputRange: [0, 1],
    outputRange: [0.94, 1],
  });
  const nextTranslateY = deckProgress.interpolate({
    inputRange: [0, 1],
    outputRange: [14, 0],
  });
  const nextOpacity = deckProgress.interpolate({
    inputRange: [0, 1],
    outputRange: [0.85, 1],
  });

  if (!topItem) return <View style={styles.deck}>{empty}</View>;

  return (
    <View
      style={styles.deck}
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
    >
      <View style={styles.deckArea}>
        {nextItem ? (
          <Animated.View
            style={[
              styles.cardSlot,
              {
                opacity: nextOpacity,
                transform: [
                  { scale: nextScale },
                  { translateY: nextTranslateY },
                ],
              },
            ]}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          >
            <DeckCardContent profile={nextItem} />
          </Animated.View>
        ) : null}
        <Animated.View
          {...responder.panHandlers}
          style={[
            styles.cardSlot,
            {
              transform: [
                { translateX: position.x },
                { translateY: position.y },
                { rotate },
              ],
            },
          ]}
        >
          <Pressable
            style={styles.cardPressable}
            disabled={acting || flying}
            onPress={onTapCard}
            accessibilityRole="button"
            accessibilityLabel={
              photoCount > 1
                ? `Show next photo of ${topItem.displayName}`
                : `View ${topItem.displayName}'s profile`
            }
          >
            <DeckCardContent profile={topItem} photoIndex={photoIndex} />
          </Pressable>
          <Pressable
            onPress={openProfile}
            disabled={acting || flying}
            accessibilityRole="button"
            accessibilityLabel={`View ${topItem.displayName}'s profile`}
            hitSlop={6}
            style={({ pressed }) => [
              styles.infoButton,
              pressed && { opacity: 0.65 },
            ]}
          >
            <Ionicons name="information" size={19} color={StaticColors.white} />
          </Pressable>
          <Animated.View
            style={[styles.stamp, styles.stampLike, { opacity: likeOpacity }]}
            pointerEvents="none"
          >
            <ThemedText style={[styles.stampText, { color: theme.success }]}>
              LIKE
            </ThemedText>
          </Animated.View>
          <Animated.View
            style={[styles.stamp, styles.stampPass, { opacity: passOpacity }]}
            pointerEvents="none"
          >
            <ThemedText style={[styles.stampText, { color: theme.like }]}>
              PASS
            </ThemedText>
          </Animated.View>
        </Animated.View>
        {acting ? (
          <View style={styles.pending} accessibilityLiveRegion="polite">
            <ActivityIndicator color={StaticColors.white} size="small" />
            <ThemedText style={styles.pendingText}>Saving decision…</ThemedText>
          </View>
        ) : null}
      </View>
    </View>
  );
});

const createStyles = (theme: ThemeTokens) => StyleSheet.create({
  deck: { flex: 1 },
  deckArea: {
    flex: 1,
    width: "100%",
    maxWidth: 520,
    alignSelf: "center",
  },
  cardSlot: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  cardPressable: { flex: 1 },
  cardInner: {
    flex: 1,
    borderRadius: BorderRadius.xl,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  lockSlot: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: "center",
    justifyContent: "center",
    zIndex: 2,
  },
  lockPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: theme.mediaScrimStrong,
  },
  lockText: { color: StaticColors.white, fontSize: 13, lineHeight: 18, fontWeight: "600" },
  cardPhoto: { flex: 1, width: "100%" },
  photoFallback: {
    alignItems: "center",
    justifyContent: "center",
    gap: Spacing.three,
  },
  fallbackIcon: {
    width: 132,
    height: 132,
    borderRadius: 66,
    alignItems: "center",
    justifyContent: "center",
  },
  presenceSlot: {
    position: "absolute",
    top: 14,
    left: 14,
    zIndex: 2,
  },
  photoCounter: {
    position: "absolute",
    top: 14,
    right: 14,
    zIndex: 2,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
    backgroundColor: blackAlpha(0.55),
  },
  photoCounterText: { color: StaticColors.white, fontSize: 11, fontWeight: "700" },
  cardScrim: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    height: 240,
  },
  cardInfo: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    padding: Spacing.four,
    paddingRight: Spacing.four + 44,
    gap: Spacing.two,
  },
  nameRow: { flexDirection: "row", alignItems: "center", gap: 7 },
  cardName: {
    color: StaticColors.white,
    fontSize: 28,
    lineHeight: 34,
    fontWeight: "700",
    flexShrink: 1,
  },
  locationRow: { flexDirection: "row", alignItems: "center", gap: 4 },
  cardSub: { color: whiteAlpha(0.9), fontSize: 14, fontWeight: "500" },
  factRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.three,
    marginTop: 2,
  },
  factItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    flexShrink: 1,
  },
  factText: {
    color: whiteAlpha(0.92),
    fontSize: 13,
    fontWeight: "600",
    flexShrink: 1,
  },
  infoButton: {
    position: "absolute",
    right: 16,
    bottom: 18,
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: whiteAlpha(0.22),
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: whiteAlpha(0.45),
  },
  stamp: {
    position: "absolute",
    top: 38,
    borderWidth: 3,
    borderRadius: 9,
    paddingHorizontal: 13,
    paddingVertical: 6,
    backgroundColor: blackAlpha(0.3),
  },
  stampLike: {
    left: 20,
    borderColor: theme.success,
    transform: [{ rotate: "-14deg" }],
  },
  stampPass: {
    right: 20,
    borderColor: theme.like,
    transform: [{ rotate: "14deg" }],
  },
  stampText: { fontSize: 27, fontWeight: "900", letterSpacing: 2 },
  pending: {
    position: "absolute",
    top: 18,
    alignSelf: "center",
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    borderRadius: BorderRadius.full,
    paddingHorizontal: 14,
    paddingVertical: 9,
    backgroundColor: blackAlpha(0.65),
  },
  pendingText: { color: StaticColors.white, fontSize: 12 },
});
