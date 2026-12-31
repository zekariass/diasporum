/**
 * Dating discovery as a deck: one big card at a time with the next person
 * peeking behind, and Not interested / Not for now / Like under it, so pass and
 * like sit on the side they swipe to.
 *
 * Swipe right = like, left = pass, up = "Not for now" (put aside, not a pass).
 * The card follows the finger, names the decision it is heading for, and flies
 * off that way while the next one comes forward; a drag that does not pass the
 * threshold springs back. The buttons send the card the same way. Tapping the
 * card opens the profile. Screen readers get the same decisions as
 * accessibility actions on the card and as the buttons below.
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
import { swipeDecision, swipeDirection, type DeckDecision } from "../utils/swipe-decision";
import { DatingAvatar } from "./dating-avatar";
import { PresenceBadge } from "./presence-badge";
import { visibleMedia } from "./profile-media-viewer";

export type { DeckDecision };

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
/** How far the card leans at the edge of the screen when dragged sideways. */
const TILT_DEGREES = 10;
const SPRING_BACK = { damping: 18, stiffness: 220 } as const;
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

const STAMPS = {
  like: { icon: "heart", label: "Like" },
  pass: { icon: "close", label: "Pass" },
  later: { icon: "time-outline", label: "Not for now" },
} as const;

/** Names the decision the card is being dragged towards; fades in with the drag. */
function SwipeStamp({
  decision,
  tx,
  ty,
  threshold,
}: {
  decision: DeckDecision;
  tx: SharedValue<number>;
  ty: SharedValue<number>;
  threshold: { x: number; y: number };
}) {
  const theme = useTheme();
  const { icon, label } = STAMPS[decision];
  const like = decision === "like";
  const color = like ? theme.textOnBrand : theme.text;
  const distance = decision === "later" ? threshold.y : threshold.x;
  const animated = useAnimatedStyle(() => {
    const x = tx.get();
    const y = ty.get();
    if (swipeDirection(x, y) !== decision) return { opacity: 0 };
    const travelled = decision === "later" ? -y : Math.abs(x);
    return {
      opacity: interpolate(
        travelled,
        [distance * 0.15, distance * 0.7],
        [0, 1],
        Extrapolation.CLAMP,
      ),
    };
  }, [decision, distance]);
  return (
    <Animated.View
      style={[styles.stampLayer, animated]}
      pointerEvents="none"
      // Seen only mid-drag; screen readers have the card's actions instead.
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
    >
      <View
        style={[
          styles.stamp,
          { backgroundColor: like ? theme.brand : theme.surfaceRaised },
        ]}
      >
        <Ionicons name={icon} size={22} color={color} />
        <ThemedText style={[TextStyles.button, { color }]}>{label}</ThemedText>
      </View>
    </Animated.View>
  );
}

function DeckCard({
  ref,
  profile,
  role,
  progress,
  gone,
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
  /** The top card is on its way out: no second decision on it meanwhile. */
  gone: SharedValue<boolean>;
  size: { width: number; height: number };
  enabled: boolean;
}) {
  const theme = useTheme();
  const reduceMotion = useReducedMotion();
  const tx = useSharedValue(0);
  const ty = useSharedValue(0);
  const name = profile.displayName;
  const media = visibleMedia(profile);
  const top = role === "top";
  const threshold = {
    x: Math.min(140, size.width * 0.3),
    y: Math.min(140, size.height * 0.22),
  };
  const flyUp = -(size.height + 160);
  const flySide = size.width * 1.5;
  const tilt = reduceMotion ? 0 : TILT_DEGREES;
  const duration = reduceMotion ? 0 : EXIT_MS;

  const flyAway = (decision: DeckDecision) => {
    "worklet";
    gone.set(true);
    progress.set(withTiming(1, { duration }));
    if (decision === "later") ty.set(withTiming(flyUp, { duration }));
    else tx.set(withTiming(decision === "like" ? flySide : -flySide, { duration }));
  };

  const leave = (decision: DeckDecision) =>
    new Promise<void>((resolve) => {
      flyAway(decision);
      // Timed on the JS side, so the decision never waits on an animation callback.
      setTimeout(resolve, duration);
    });

  const restore = () => {
    gone.set(false);
    tx.set(withSpring(0, SPRING_BACK));
    ty.set(withSpring(0, SPRING_BACK));
    progress.set(withTiming(0, { duration }));
  };

  useImperativeHandle(ref, () => ({ dismiss: leave, restore }));

  const swiped = (decision: DeckDecision) => {
    haptic.light();
    setTimeout(() => onDecide(profile, decision, true), duration);
  };

  const pan = usePanGesture({
    enabled: top && enabled,
    // Sideways or up; a straight downward drag never starts it.
    activeOffsetX: [-12, 12],
    activeOffsetY: [-12, 100000],
    onUpdate: (event) => {
      "worklet";
      if (gone.get()) return;
      const x = event.translationX;
      const y = event.translationY < 0 ? event.translationY : event.translationY * 0.2;
      tx.set(x);
      ty.set(y);
      progress.set(Math.min(1, Math.max(Math.abs(x) / threshold.x, -y / threshold.y)));
    },
    onDeactivate: (event) => {
      "worklet";
      if (gone.get()) return;
      const decision = event.canceled
        ? null
        : swipeDecision(
            {
              x: event.translationX,
              y: event.translationY,
              velocityX: event.velocityX,
              velocityY: event.velocityY,
            },
            threshold,
          );
      if (decision) {
        flyAway(decision);
        scheduleOnRN(swiped, decision);
      } else {
        tx.set(withSpring(0, SPRING_BACK));
        ty.set(withSpring(0, SPRING_BACK));
        progress.set(withSpring(0, SPRING_BACK));
      }
    },
  });

  const animated = useAnimatedStyle(() => {
    if (!top) {
      const p = progress.get();
      return {
        transform: [
          { translateX: 0 },
          { translateY: interpolate(p, [0, 1], [size.height * 0.03 + PEEK, 0]) },
          { rotate: "0deg" },
          { scale: interpolate(p, [0, 1], [0.94, 1]) },
        ],
      };
    }
    const x = tx.get();
    const y = ty.get();
    return {
      transform: [
        { translateX: x },
        { translateY: y },
        { rotate: `${interpolate(x, [-size.width, size.width], [-tilt, tilt])}deg` },
        { scale: interpolate(y, [flyUp, 0], [0.96, 1], Extrapolation.CLAMP) },
      ],
    };
  }, [top, size.width, size.height, flyUp, tilt]);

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
        {top
          ? (["like", "pass", "later"] as const).map((decision) => (
              <SwipeStamp
                key={decision}
                decision={decision}
                tx={tx}
                ty={ty}
                threshold={threshold}
              />
            ))
          : null}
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
  const gone = useSharedValue(false);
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
    gone.set(false);
  }, [gone, progress, topId]);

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
  /** From a button or a screen reader; ignored while a swipe is under way. */
  const decide: CardHandlers["onDecide"] = (profile, decision, left) => {
    if (!left && gone.get()) return;
    onDecide(profile, decision, left);
  };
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
              gone={gone}
              size={size}
              enabled={isTop && !locked}
              onOpen={onOpen}
              onOpenMedia={onOpenMedia}
              onMore={onMore}
              onDecide={decide}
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
          onPress={() => decide(top, "pass")}
        />
        <DeckButton
          icon="time-outline"
          label={`Not for now, show ${top.displayName} later`}
          size={60}
          disabled={locked}
          onPress={() => decide(top, "later")}
        />
        <DeckButton
          icon="heart"
          brand
          label={`Like ${top.displayName}`}
          size={76}
          busy={busy}
          disabled={locked}
          onPress={() => decide(top, "like")}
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
        {[60, 60, 76].map((size, index) => (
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
  stampLayer: {
    ...StyleSheet.absoluteFill,
    alignItems: "center",
    justifyContent: "center",
  },
  stamp: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    paddingHorizontal: Spacing.three + 4,
    paddingVertical: Spacing.two + 4,
    borderRadius: BorderRadius.full,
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
