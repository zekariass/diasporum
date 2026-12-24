/**
 * Dating discovery as a deck: one big card at a time with the next person
 * peeking behind, and Not interested / Like / Not for now under it.
 *
 * The only gesture is swipe up = "Not for now": the card flies up and the next
 * one comes forward; a drag that does not pass the threshold springs back.
 * There is deliberately no left/right swipe. Tapping the card opens the
 * profile. Screen readers get the same decisions as accessibility actions on
 * the card (the swipe has no equivalent there) and as the buttons below.
 *
 * Photos follow the same rules as everywhere in Dating: the server only sends
 * a photo this viewer may see; otherwise the member's avatar is shown.
 */
import React, { useImperativeHandle, useLayoutEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  View,
  type AccessibilityActionEvent,
  type LayoutChangeEvent,
  useWindowDimensions,
} from "react-native";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import {
  GestureDetector,
  GestureHandlerRootView,
  usePanGesture,
} from "react-native-gesture-handler";
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import { ThemedText } from "@/components/themed-text";
import { BrandPalette, whiteAlpha } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";
import { RoundIconButton } from "@/shared/components/concept-kit";
import { BorderRadius, Elevation, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import { haptic } from "@/shared/utils/haptics";
import type { PublicMatchmakingProfile } from "../types/matchmaking-types";
import { factsLabel, factsLine, nameWithAge, placeOf } from "../utils/person-meta";
import { DatingAvatar } from "./dating-avatar";
import { PresenceBadge } from "./presence-badge";
import { visibleMedia } from "./profile-media-viewer";

export type DeckDecision = "like" | "pass" | "later";

export interface DeckHandle {
  /** Animates the top card out for a decision made with a button. */
  dismiss: (decision: DeckDecision) => Promise<void>;
  /** Brings a card that left back into place, e.g. when its decision failed. */
  restore: () => void;
}

const CARD_RADIUS = BorderRadius.xl + 4;
/** How far the next card sits below the top one, so its edge peeks out. */
const PEEK = 10;
const EXIT_MS = 240;
/** Behind the avatar while photos are private; white text keeps its contrast at the bottom. */
const AVATAR_GRADIENT = [
  BrandPalette.violet100,
  BrandPalette.violet400,
  BrandPalette.violet950,
] as const;
const MAX_CHIPS = 5;

type CardHandlers = {
  onOpen: (profile: PublicMatchmakingProfile) => void;
  onOpenMedia: (profile: PublicMatchmakingProfile, index: number) => void;
  onMore: (profile: PublicMatchmakingProfile) => void;
  /**
   * A decision on the top card. `left` is true when the card already flew
   * away (the swipe); otherwise the caller animates it with `dismiss`.
   */
  onDecide: (profile: PublicMatchmakingProfile, decision: DeckDecision, left?: boolean) => void;
};

function CardMedia({
  profile,
  width,
}: {
  profile: PublicMatchmakingProfile;
  width: number;
}) {
  // Remembered by URL, so a refreshed (re-signed) photo gets another try.
  const [failed, setFailed] = useState<string | null>(null);
  const photo = profile.photoUrl && failed !== profile.photoUrl ? profile.photoUrl : null;
  if (photo) {
    return (
      <Image
        source={{ uri: photo }}
        style={StyleSheet.absoluteFill}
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
    <LinearGradient
      colors={AVATAR_GRADIENT}
      locations={[0, 0.55, 1]}
      style={[StyleSheet.absoluteFill, styles.avatarFill]}
    >
      <DatingAvatar
        avatarKey={profile.avatarKey}
        name={profile.displayName}
        size={Math.round(Math.min(180, Math.max(96, width * 0.46)))}
      />
    </LinearGradient>
  );
}

/** What sits over the bottom of the card: verified, name, place, facts, chips. */
function CardInfo({ profile }: { profile: PublicMatchmakingProfile }) {
  const theme = useTheme();
  const place = placeOf(profile);
  const facts = factsLine(profile);
  const bio = profile.bio?.replace(/\s+/g, " ").trim();
  const chips = [...(profile.languages ?? []).slice(0, 2), ...(profile.interests ?? [])].slice(
    0,
    MAX_CHIPS,
  );
  const white = { color: theme.staticWhite };
  return (
    <View style={styles.info} pointerEvents="none">
      <View style={styles.badges}>
        <PresenceBadge online={profile.online} lastActiveAt={profile.lastActiveAt} />
        {profile.verificationStatus === "VERIFIED" ? (
          <View style={[styles.glassPill, { backgroundColor: whiteAlpha(0.22) }]}>
            <Ionicons name="checkmark" size={13} color={theme.staticWhite} />
            <ThemedText style={[TextStyles.labelSmall, white]}>Verified</ThemedText>
          </View>
        ) : null}
      </View>
      <ThemedText style={[TextStyles.largeTitle, white]} numberOfLines={2}>
        {nameWithAge(profile)}
      </ThemedText>
      {place ? (
        <ThemedText style={[TextStyles.secondary, white]} numberOfLines={1}>
          Lives in {place}
        </ThemedText>
      ) : null}
      {facts ? (
        <ThemedText
          style={[TextStyles.secondary, white]}
          numberOfLines={1}
          accessibilityLabel={factsLabel(profile) ?? undefined}
        >
          {facts}
        </ThemedText>
      ) : null}
      {bio ? (
        <ThemedText style={[TextStyles.caption, styles.bio, white]} numberOfLines={2}>
          {bio}
        </ThemedText>
      ) : null}
      {chips.length ? (
        <View style={styles.chips}>
          {chips.map((chip) => (
            <View
              key={chip}
              style={[styles.chip, { backgroundColor: whiteAlpha(0.2) }]}
            >
              <ThemedText style={[TextStyles.labelSmall, white]} numberOfLines={1}>
                {chip}
              </ThemedText>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

function DeckCard({
  ref,
  profile,
  role,
  progress,
  size,
  enabled,
  onOpen,
  onOpenMedia,
  onMore,
  onDecide,
}: CardHandlers & {
  ref?: React.Ref<DeckHandle>;
  profile: PublicMatchmakingProfile;
  role: "top" | "behind";
  /** 0 → 1 as the top card leaves; brings the card behind forward. */
  progress: SharedValue<number>;
  size: { width: number; height: number };
  enabled: boolean;
}) {
  const theme = useTheme();
  const reduceMotion = useReducedMotion();
  const ty = useSharedValue(0);
  // 0 in place; 1 faded out after a like (scales up) or pass (drops down).
  const fade = useSharedValue(0);
  const fadeDirection = useSharedValue(1);
  const name = profile.displayName;
  const media = visibleMedia(profile);
  const top = role === "top";
  const threshold = Math.min(140, size.height * 0.22);
  const flyTo = -(size.height + 160);
  const duration = reduceMotion ? 0 : EXIT_MS;

  const leave = (decision: DeckDecision) =>
    new Promise<void>((resolve) => {
      progress.set(withTiming(1, { duration }));
      if (decision === "later") {
        ty.set(withTiming(flyTo, { duration }));
      } else {
        fadeDirection.set(decision === "like" ? 1 : -1);
        fade.set(withTiming(1, { duration }));
      }
      // Timed on the JS side, so the decision never waits on an animation callback.
      setTimeout(resolve, duration);
    });

  const restore = () => {
    ty.set(withSpring(0, { damping: 18, stiffness: 220 }));
    fade.set(withTiming(0, { duration }));
    progress.set(withTiming(0, { duration }));
  };

  useImperativeHandle(ref, () => ({ dismiss: leave, restore }));

  const swipedUp = () => {
    haptic.light();
    setTimeout(() => onDecide(profile, "later", true), duration);
  };

  const pan = usePanGesture({
    enabled: top && enabled,
    // Up only: a downward drag never starts it, a sideways one lets go.
    activeOffsetY: [-12, 100000],
    failOffsetX: [-28, 28],
    onUpdate: (event) => {
      "worklet";
      const y = event.translationY;
      const lifted = y < 0 ? y : y * 0.2;
      ty.set(lifted);
      progress.set(Math.min(1, Math.max(0, -lifted / threshold)));
    },
    onDeactivate: (event) => {
      "worklet";
      const committed =
        !event.canceled && (-event.translationY > threshold || event.velocityY < -900);
      if (committed) {
        ty.set(withTiming(flyTo, { duration }));
        progress.set(withTiming(1, { duration }));
        scheduleOnRN(swipedUp);
      } else {
        ty.set(withSpring(0, { damping: 18, stiffness: 220 }));
        progress.set(withSpring(0, { damping: 18, stiffness: 220 }));
      }
    },
  });

  const animated = useAnimatedStyle(() => {
    if (!top) {
      const p = progress.get();
      return {
        opacity: 1,
        transform: [
          { translateY: interpolate(p, [0, 1], [size.height * 0.03 + PEEK, 0]) },
          { scale: interpolate(p, [0, 1], [0.94, 1]) },
        ],
      };
    }
    const f = fade.get();
    const y = ty.get();
    const direction = fadeDirection.get();
    return {
      opacity: interpolate(f, [0, 1], [1, 0]),
      transform: [
        { translateY: y + f * 40 * -direction },
        {
          scale:
            interpolate(f, [0, 1], [1, direction > 0 ? 1.05 : 0.92]) *
            interpolate(y, [flyTo, 0], [0.96, 1], Extrapolation.CLAMP),
        },
      ],
    };
  }, [top, size.height, flyTo]);

  const onAction = (event: AccessibilityActionEvent) => {
    switch (event.nativeEvent.actionName) {
      case "activate":
        return onOpen(profile);
      case "like":
        return onDecide(profile, "like");
      case "pass":
        return onDecide(profile, "pass");
      case "later":
        return onDecide(profile, "later");
    }
  };

  const place = placeOf(profile);
  const card = (
    <Animated.View
      style={[
        styles.shell,
        { backgroundColor: theme.surfaceRaised },
        top ? Elevation[2] : Elevation[1],
        animated,
      ]}
      pointerEvents={top ? "auto" : "none"}
      importantForAccessibility={top ? "auto" : "no-hide-descendants"}
      accessibilityElementsHidden={!top}
    >
      {/* The clip lives on an inner view: on iOS it would also clip the shadow. */}
      <View style={styles.clip}>
        <Pressable
          onPress={() => onOpen(profile)}
          disabled={!top}
          accessibilityRole="button"
          accessibilityLabel={`View ${name}'s profile`}
          // The card swallows what is drawn on it, so a screen reader hears it here.
          accessibilityHint={[
            nameWithAge(profile),
            place ? `lives in ${place}` : null,
            profile.verificationStatus === "VERIFIED" ? "verified" : null,
            factsLabel(profile),
          ]
            .filter(Boolean)
            .join(", ")}
          accessibilityActions={[
            { name: "activate", label: "Open profile" },
            { name: "like", label: `Like ${name}` },
            { name: "pass", label: `Not interested in ${name}` },
            { name: "later", label: `Not for now, show ${name} later` },
          ]}
          onAccessibilityAction={onAction}
          style={StyleSheet.absoluteFill}
        >
          <CardMedia profile={profile} width={size.width} />
          <LinearGradient
            colors={["transparent", theme.mediaScrim, theme.mediaScrimStrong]}
            locations={[0.35, 0.68, 1]}
            style={styles.scrim}
            pointerEvents="none"
          />
          <CardInfo profile={profile} />
        </Pressable>

        <View style={styles.topRow} pointerEvents="box-none">
          {media.length > 0 ? (
            <Pressable
              onPress={() => onOpenMedia(profile, 0)}
              accessibilityRole="imagebutton"
              accessibilityLabel={`Open ${name}'s photos, ${media.length}`}
              hitSlop={6}
              style={({ pressed }) => [
                styles.glassPill,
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
            <View style={[styles.glassPill, { backgroundColor: theme.mediaScrim }]}>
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
            size={36}
            disabled={!enabled}
            onPress={() => onMore(profile)}
          />
        </View>
      </View>
    </Animated.View>
  );
  // Always wrapped, so the card does not remount when it moves to the top.
  return <GestureDetector gesture={pan}>{card}</GestureDetector>;
}

/** A round decision button under the card, raised off the page like the concept. */
function DeckButton({
  icon,
  label,
  size,
  brand = false,
  busy = false,
  disabled,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  size: number;
  brand?: boolean;
  busy?: boolean;
  disabled: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  const color = brand ? theme.textOnBrand : theme.textSecondary;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || busy}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: disabled || busy, busy }}
      style={({ pressed }) => [
        styles.deckButton,
        {
          width: size,
          height: size,
          backgroundColor: brand ? theme.brand : theme.surfaceRaised,
          borderColor: brand ? theme.brand : theme.borderSubtle,
        },
        Elevation[2],
        (pressed || disabled) && styles.pressed,
        pressed && styles.pressedScale,
      ]}
    >
      {busy ? (
        <ActivityIndicator color={color} />
      ) : (
        <Ionicons name={icon} size={Math.round(size * 0.42)} color={color} />
      )}
    </Pressable>
  );
}

export function DiscoveryDeck({
  ref,
  profiles,
  busy = false,
  disabled = false,
  onOpen,
  onOpenMedia,
  onMore,
  onDecide,
}: CardHandlers & {
  ref?: React.Ref<DeckHandle>;
  /** The top card first, then the one peeking behind it. */
  profiles: PublicMatchmakingProfile[];
  /** A decision on the top card is being sent. */
  busy?: boolean;
  disabled?: boolean;
}) {
  const progress = useSharedValue(0);
  const topRef = useRef<DeckHandle>(null);
  const viewport = useWindowDimensions();
  const [measured, setMeasured] = useState<{ width: number; height: number } | null>(null);
  // A first guess until the stage is measured, so the card shows at once.
  const size = measured ?? {
    width: viewport.width - Spacing.three * 2,
    height: Math.round(viewport.height * 0.5),
  };
  const top = profiles[0];
  const next = profiles[1];
  const topId = top?.userId ?? null;

  // A new top card: the one behind starts from its resting place again.
  useLayoutEffect(() => {
    progress.set(0);
  }, [progress, topId]);

  useImperativeHandle(ref, () => ({
    dismiss: (decision) => topRef.current?.dismiss(decision) ?? Promise.resolve(),
    restore: () => topRef.current?.restore(),
  }));

  const onLayout = (event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    setMeasured((current) =>
      current && current.width === width && current.height === height
        ? current
        : { width, height },
    );
  };

  if (!top) return null;
  const locked = disabled || busy;
  return (
    <GestureHandlerRootView style={styles.root}>
      <View style={styles.stage} onLayout={onLayout}>
        {/* One keyed list (behind first, so the top draws over it): the card
            behind keeps its instance, image included, when it moves up. */}
        {(next ? [next, top] : [top]).map((profile) => {
          const isTop = profile === top;
          return (
            <DeckCard
              key={profile.userId}
              ref={isTop ? topRef : undefined}
              profile={profile}
              role={isTop ? "top" : "behind"}
              progress={progress}
              size={size}
              enabled={isTop && !locked}
              onOpen={onOpen}
              onOpenMedia={onOpenMedia}
              onMore={onMore}
              onDecide={onDecide}
            />
          );
        })}
      </View>
      <View style={styles.actions}>
        <DeckButton
          icon="close"
          label={`Not interested in ${top.displayName}`}
          size={60}
          disabled={locked}
          onPress={() => onDecide(top, "pass")}
        />
        <DeckButton
          icon="heart"
          brand
          label={`Like ${top.displayName}`}
          size={76}
          busy={busy}
          disabled={locked}
          onPress={() => onDecide(top, "like")}
        />
        <DeckButton
          icon="time-outline"
          label={`Not for now, show ${top.displayName} later`}
          size={60}
          disabled={locked}
          onPress={() => onDecide(top, "later")}
        />
      </View>
    </GestureHandlerRootView>
  );
}

/** One card-shaped placeholder while the deck loads. */
export function DiscoveryDeckSkeleton() {
  const theme = useTheme();
  return (
    <View style={styles.root} accessible accessibilityLabel="Loading people">
      <View style={styles.stage}>
        <View style={[styles.shell, styles.skeleton, { backgroundColor: theme.selected }]} />
      </View>
      <View style={styles.actions}>
        {[60, 76, 60].map((size, index) => (
          <View
            key={index}
            style={{
              width: size,
              height: size,
              borderRadius: size / 2,
              backgroundColor: theme.selected,
            }}
          />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  stage: { flex: 1, marginHorizontal: Spacing.three },
  // Shadow carrier: rounded, never clipped.
  shell: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: PEEK,
    borderRadius: CARD_RADIUS,
  },
  clip: { flex: 1, borderRadius: CARD_RADIUS, overflow: "hidden" },
  skeleton: { opacity: 0.8 },
  avatarFill: { alignItems: "center", paddingTop: "14%" },
  scrim: { position: "absolute", left: 0, right: 0, bottom: 0, height: "62%" },
  info: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: Spacing.three + 4,
    paddingBottom: Spacing.three + 4,
    gap: 4,
    alignItems: "flex-start",
  },
  badges: { flexDirection: "row", alignItems: "center", gap: Spacing.two, marginBottom: 2 },
  bio: { opacity: 0.92 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 4 },
  chip: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: BorderRadius.full,
    maxWidth: 180,
  },
  glassPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: Spacing.two + 2,
    paddingVertical: 4,
    borderRadius: BorderRadius.full,
  },
  topRow: {
    position: "absolute",
    top: Spacing.three,
    left: Spacing.three,
    right: Spacing.three,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  pressed: { opacity: 0.75 },
  pressedScale: { transform: [{ scale: 0.95 }] },
  actions: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: Spacing.four,
    paddingTop: Spacing.three,
    paddingBottom: Spacing.three,
  },
  deckButton: {
    borderRadius: BorderRadius.full,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
});
