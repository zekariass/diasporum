/**
 * SponsoredCard — native sponsored slot for feed and marketplace lists.
 * Always labelled "Sponsored" with the advertiser's name. In the "card" look
 * the whole card and the call-to-action open the destination; in the "post"
 * look only the link (CTA pill / link line) does — the image opens a
 * full-screen viewer and the action row works like a post's.
 *
 * Two looks:
 * - "card" (default): a bordered card for marketplace lists.
 * - "post": mirrors the feed's PostItem row (avatar column, header, body,
 *   media, action row) so a feed ad reads like a post — with the advertiser
 *   name and an always-visible "Sponsored" label where the post time sits.
 */

import React, { useState } from "react";
import {
  Pressable,
  Share,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { Image } from "expo-image";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { BrandColors } from "@/shared/theme/colors";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import type { AdSlot } from "../types/ads-types";
import { adDestination, logoUrl, primaryImageUrl } from "../utils/ad-destination";
import { PhotoViewerModal } from "@/shared/components/photo-viewer-modal";
import { SponsoredPostActions } from "./sponsored-post-actions";

export type SponsoredCardVariant = "card" | "post";

interface Props {
  slot: AdSlot;
  onPress: (slot: AdSlot) => void;
  /** Outer spacing override, e.g. to drop the list margins in a preview. */
  style?: StyleProp<ViewStyle>;
  /** "card" for marketplace lists (default); "post" to blend into the home feed. */
  variant?: SponsoredCardVariant;
}

const DEFAULT_CTA: Record<string, string> = {
  route: "View",
  external: "Learn more",
};

/** Matches the 1.91:1 crop the creative editor asks advertisers for. */
export const SPONSORED_IMAGE_ASPECT = 1.91;

function initials(name: string | null): string {
  if (!name) return "";
  const words = name.trim().split(/\s+/).filter((w) => /\p{L}|\p{N}/u.test(w));
  return words
    .slice(0, 2)
    .map((w) => Array.from(w)[0] ?? "")
    .join("")
    .toUpperCase();
}

function hostOf(url: string | null): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname.replace(/^www\./, "") || null;
  } catch {
    return null;
  }
}

/** Feed-post avatar size — matches PostItem's author Avatar. */
const AVATAR_SIZE = 42;

function AdvertiserLogo({
  uri,
  name,
  avatar = false,
}: {
  uri: string | null;
  name: string | null;
  /** Render like the feed's circular author Avatar instead of the card tile. */
  avatar?: boolean;
}) {
  const theme = useTheme();
  const [failedUri, setFailedUri] = useState<string | null>(null);
  const shown = uri && uri !== failedUri ? uri : null;
  const letters = initials(name);

  if (avatar) {
    return shown ? (
      <View
        style={[styles.avatar, { backgroundColor: BrandColors.white, borderColor: theme.border }]}
        testID="sponsored-logo"
      >
        <Image
          source={{ uri: shown }}
          style={styles.logoImage}
          contentFit="contain"
          transition={150}
          recyclingKey={shown}
          onError={() => setFailedUri(shown)}
          testID="sponsored-logo-image"
          accessibilityIgnoresInvertColors
        />
      </View>
    ) : (
      // Same neutral initial disc as the feed's Avatar fallback.
      <View
        style={[styles.avatar, styles.avatarFallback, { backgroundColor: theme.backgroundSelected }]}
        testID="sponsored-logo-fallback"
      >
        {letters ? (
          <ThemedText style={styles.avatarInitials} themeColor="textSecondary">
            {letters}
          </ThemedText>
        ) : (
          <Ionicons name="megaphone-outline" size={18} color={theme.textSecondary} />
        )}
      </View>
    );
  }

  if (shown) {
    return (
      <View
        style={[styles.logo, { backgroundColor: BrandColors.white, borderColor: theme.border }]}
        testID="sponsored-logo"
      >
        {/* Logos are uploaded as square crops; contain keeps any off-square
            or transparent logo whole instead of clipping its edges. */}
        <Image
          source={{ uri: shown }}
          style={styles.logoImage}
          contentFit="contain"
          transition={150}
          recyclingKey={shown}
          onError={() => setFailedUri(shown)}
          testID="sponsored-logo-image"
          accessibilityIgnoresInvertColors
        />
      </View>
    );
  }
  return (
    <View
      style={[styles.logo, { backgroundColor: theme.primarySurface, borderColor: theme.primarySurface }]}
      testID="sponsored-logo-fallback"
    >
      {letters ? (
        <ThemedText style={[styles.initials, { color: theme.primaryDark }]}>{letters}</ThemedText>
      ) : (
        <Ionicons name="megaphone" size={18} color={theme.primary} />
      )}
    </View>
  );
}

export function SponsoredCard({ variant = "card", ...props }: Props) {
  return variant === "post" ? <SponsoredPostSlot {...props} /> : <SponsoredCardSlot {...props} />;
}

type SlotProps = Omit<Props, "variant">;

// ── Post variant ─────────────────────────────────────────────────────────────
// Layout constants mirror PostItem (features/feed/components/post-item.tsx).
const MEDIA_RADIUS = 12;
const MEDIA_MAX_HEIGHT = 320;
const MIN_RATIO = 0.56; // 9:16 portrait
const MAX_RATIO = 1.91; // wide landscape
const RATIO_CACHE_MAX = 200;

/** Measured ad-image aspect ratios keyed by URL, shared across mounts so a
 * revisited ad keeps its real shape instead of resizing after load. */
const adImageRatios = new Map<string, number>();
function cacheRatio(url: string, ratio: number) {
  if (adImageRatios.size >= RATIO_CACHE_MAX && !adImageRatios.has(url)) {
    const oldest = adImageRatios.keys().next().value;
    if (oldest !== undefined) adImageRatios.delete(oldest);
  }
  adImageRatios.set(url, ratio);
}
function clampRatio(w: number, h: number) {
  return Math.min(MAX_RATIO, Math.max(MIN_RATIO, w / h));
}

function SponsoredPostSlot({ slot, onPress, style }: SlotProps) {
  const theme = useTheme();
  const [failedImage, setFailedImage] = useState<string | null>(null);
  const [measured, setMeasured] = useState<{ url: string; ratio: number } | null>(null);
  const [viewerOpen, setViewerOpen] = useState(false);
  const imageUrl = primaryImageUrl(slot);
  const image = imageUrl && imageUrl !== failedImage ? imageUrl : null;
  // Start at the 1.91:1 creative crop until the bitmap reports its real size.
  const ratio = image
    ? measured?.url === image
      ? measured.ratio
      : (adImageRatios.get(image) ?? SPONSORED_IMAGE_ASPECT)
    : SPONSORED_IMAGE_ASPECT;
  const destination = adDestination(slot);
  const tappable = destination.kind !== "none";
  // Only the link (CTA pill / link line) opens the destination and records
  // the ad click — the row itself, the media and the actions never do.
  const open = () => onPress(slot);
  // A boosted feed post keeps its real engagement row and only shows a CTA
  // the advertiser explicitly set; dedicated creatives fall back to a default.
  const boostedPostId = slot.sourceType === "FEED_POST" ? slot.sourceId : null;
  const ctaLabel =
    slot.callToActionLabel ??
    (tappable && !boostedPostId ? DEFAULT_CTA[destination.kind] : null);
  const advertiser = slot.advertiserName ?? "Sponsored";
  const title = slot.headline ?? slot.description;
  const host = destination.kind === "external" ? hostOf(destination.url) : null;
  const linkLine = boostedPostId
    ? ""
    : [host, slot.description].filter(Boolean).join(" · ");

  const share = () => {
    const link = destination.kind === "external" ? destination.url : null;
    void Share.share({
      message: [slot.headline ?? advertiser, link].filter(Boolean).join("\n"),
    }).catch(() => {});
  };

  return (
    <View
      accessibilityLabel={`Sponsored by ${advertiser}${title ? `: ${title}` : ""}`}
      testID="sponsored-post"
      style={[
        styles.postRow,
        { backgroundColor: theme.background, borderBottomColor: theme.border },
        style,
      ]}
    >
      <View style={styles.avatarCol}>
        <AdvertiserLogo uri={logoUrl(slot)} name={slot.advertiserName} avatar />
      </View>

      <View style={styles.postBody}>
        {/* Header: advertiser · Sponsored (in the slot PostItem shows the time) */}
        <View style={styles.postHeader}>
          <ThemedText style={styles.postName} numberOfLines={1}>
            {advertiser}
          </ThemedText>
          <View style={styles.sponsoredTag}>
            <Ionicons name="megaphone-outline" size={12} color={theme.textSecondary} />
            <ThemedText style={styles.postTime} themeColor="textSecondary">
              Sponsored
            </ThemedText>
          </View>
        </View>

        {slot.headline ? (
          <ThemedText style={styles.postTitle} numberOfLines={3}>
            {slot.headline}
          </ThemedText>
        ) : null}
        {slot.primaryText ? (
          <ThemedText style={styles.postText}>{slot.primaryText}</ThemedText>
        ) : null}

        {image ? (
          <Pressable
            style={styles.mediaWrap}
            onPress={() => setViewerOpen(true)}
            accessibilityRole="imagebutton"
            accessibilityLabel="View image full screen"
            testID="sponsored-media"
          >
            <Image
              source={{ uri: image }}
              style={[
                styles.postImage,
                { aspectRatio: ratio, backgroundColor: theme.backgroundElement },
              ]}
              contentFit="cover"
              transition={200}
              recyclingKey={image}
              onLoad={(e) => {
                const { width, height } = e.source;
                if (width > 0 && height > 0) {
                  const r = clampRatio(width, height);
                  cacheRatio(image, r);
                  setMeasured({ url: image, ratio: r });
                }
              }}
              onError={() => setFailedImage(image)}
              accessibilityLabel={title ?? "Sponsored image"}
              testID="sponsored-image"
            />
          </Pressable>
        ) : null}
        {image ? (
          <PhotoViewerModal
            visible={viewerOpen}
            mediaIds={[image]}
            resolve={resolveUrl}
            onClose={() => setViewerOpen(false)}
          />
        ) : null}

        {tappable && linkLine ? (
          <Pressable
            onPress={open}
            hitSlop={6}
            accessibilityRole="link"
            accessibilityLabel={`Open ${host ?? "link"}`}
            testID="sponsored-link"
          >
            <ThemedText style={[styles.linkLine, { color: theme.primary }]} numberOfLines={1}>
              {linkLine}
            </ThemedText>
          </Pressable>
        ) : linkLine ? (
          <ThemedText style={styles.linkLine} themeColor="textSecondary" numberOfLines={1}>
            {linkLine}
          </ThemedText>
        ) : null}
        {ctaLabel && tappable ? (
          <Pressable
            onPress={open}
            style={({ pressed }) => [
              styles.ctaButton,
              { borderColor: theme.primary },
              pressed && styles.actionPressed,
            ]}
            accessibilityRole="link"
            accessibilityLabel={ctaLabel}
            testID="sponsored-cta"
          >
            <ThemedText
              style={[styles.ctaButtonText, { color: theme.primary }]}
              numberOfLines={1}
            >
              {ctaLabel}
            </ThemedText>
            <Ionicons
              name={destination.kind === "external" ? "open-outline" : "chevron-forward"}
              size={14}
              color={theme.primary}
            />
          </Pressable>
        ) : null}

        {boostedPostId ? (
          <SponsoredPostActions postId={boostedPostId} variant="post" />
        ) : (
          // A dedicated creative has no post behind it, so there is nothing to
          // like, reply to or save — sharing is the only real action.
          <View style={styles.postActions}>
            <PostAction
              icon="paper-plane-outline"
              size={20}
              label="Share"
              onPress={share}
              color={theme.textSecondary}
            />
          </View>
        )}
      </View>
    </View>
  );
}

const resolveUrl = (url: string) => Promise.resolve(url);

function PostAction({
  icon,
  size,
  label,
  onPress,
  color,
  style,
}: {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  size: number;
  label: string;
  onPress?: () => void;
  color: string;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      style={({ pressed }) => [styles.action, style, pressed && styles.actionPressed]}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <Ionicons name={icon} size={size} color={color} />
    </Pressable>
  );
}

// ── Card variant ─────────────────────────────────────────────────────────────
function SponsoredCardSlot({ slot, onPress, style }: SlotProps) {
  const theme = useTheme();
  const [failedImage, setFailedImage] = useState<string | null>(null);
  const imageUrl = primaryImageUrl(slot);
  const image = imageUrl && imageUrl !== failedImage ? imageUrl : null;
  const destination = adDestination(slot);
  const tappable = destination.kind !== "none";
  const ctaLabel =
    slot.callToActionLabel ?? (tappable ? DEFAULT_CTA[destination.kind] : null);
  const advertiser = slot.advertiserName ?? "Sponsored";
  const title = slot.headline ?? slot.description;
  const host = destination.kind === "external" ? hostOf(destination.url) : null;
  const showFooter = Boolean(slot.headline || slot.description || (ctaLabel && tappable));
  // A boosted feed post carries the post's own engagement row; inner buttons
  // handle their own taps, so they never trigger the card's ad-click open.
  const boostedPostId = slot.sourceType === "FEED_POST" ? slot.sourceId : null;

  return (
    <Pressable
      onPress={tappable ? () => onPress(slot) : undefined}
      disabled={!tappable}
      accessibilityRole={tappable ? "button" : undefined}
      accessibilityLabel={`Sponsored by ${advertiser}${title ? `: ${title}` : ""}`}
      style={({ pressed }) => [
        styles.card,
        { borderColor: theme.border, backgroundColor: theme.background },
        pressed && tappable ? styles.pressed : null,
        style,
      ]}
    >
      <View style={styles.header}>
        <AdvertiserLogo uri={logoUrl(slot)} name={slot.advertiserName} />
        <View style={styles.headerText}>
          <ThemedText style={styles.advertiser} numberOfLines={1}>
            {advertiser}
          </ThemedText>
          <View style={styles.sponsoredRow}>
            <ThemedText style={[styles.label, { color: theme.textSecondary }]}>
              Sponsored
            </ThemedText>
            <Ionicons name="megaphone-outline" size={11} color={theme.textSecondary} />
          </View>
        </View>
      </View>

      {slot.primaryText ? (
        <ThemedText style={styles.body} numberOfLines={4}>
          {slot.primaryText}
        </ThemedText>
      ) : null}

      {image ? (
        <View style={[styles.media, { backgroundColor: theme.backgroundElement }]}>
          <Image
            source={{ uri: image }}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            transition={200}
            recyclingKey={image}
            onError={() => setFailedImage(image)}
            accessibilityLabel={title ?? "Sponsored image"}
            testID="sponsored-image"
          />
        </View>
      ) : null}

      {showFooter ? (
        <View
          style={[
            styles.footer,
            image
              ? { backgroundColor: theme.backgroundElement }
              : [styles.footerNoImage, { backgroundColor: theme.primarySurface }],
          ]}
        >
          <View style={styles.footerText}>
            {host ? (
              <ThemedText
                style={[styles.host, { color: theme.textSecondary }]}
                numberOfLines={1}
              >
                {host.toUpperCase()}
              </ThemedText>
            ) : null}
            {slot.headline ? (
              <ThemedText style={styles.headline} numberOfLines={2}>
                {slot.headline}
              </ThemedText>
            ) : null}
            {slot.description ? (
              <ThemedText
                style={[styles.description, { color: theme.textSecondary }]}
                numberOfLines={2}
              >
                {slot.description}
              </ThemedText>
            ) : null}
          </View>
          {ctaLabel && tappable ? (
            <View style={[styles.cta, { backgroundColor: theme.primary }]}>
              <ThemedText style={styles.ctaText} numberOfLines={1}>
                {ctaLabel}
              </ThemedText>
              <Ionicons
                name={destination.kind === "external" ? "open-outline" : "chevron-forward"}
                size={14}
                color={BrandColors.white}
              />
            </View>
          ) : null}
        </View>
      ) : null}
      {boostedPostId ? <SponsoredPostActions postId={boostedPostId} /> : null}
      {!image && !showFooter && !boostedPostId ? <View style={styles.endSpacer} /> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    marginHorizontal: Spacing.three,
    marginVertical: Spacing.two,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: BorderRadius.lg,
    overflow: "hidden",
    paddingTop: Spacing.three,
    shadowColor: "#1E1446",
    shadowOpacity: 0.06,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  pressed: { opacity: 0.88 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two + 2,
    paddingHorizontal: Spacing.three,
  },
  logo: {
    width: 40,
    height: 40,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  logoImage: { width: "100%", height: "100%" },
  initials: { fontSize: 15, lineHeight: 20, fontWeight: "800" },
  headerText: { flex: 1, gap: 1 },
  advertiser: { fontWeight: "700", fontSize: 15, lineHeight: 20 },
  sponsoredRow: { flexDirection: "row", alignItems: "center", gap: 4 },
  label: { fontSize: 12, lineHeight: 16, fontWeight: "500" },
  body: {
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.two + 2,
    fontSize: 15,
    lineHeight: 21,
  },
  media: {
    width: "100%",
    aspectRatio: SPONSORED_IMAGE_ASPECT,
    marginTop: Spacing.three,
    overflow: "hidden",
  },
  footer: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.three,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.three - 2,
    marginTop: Spacing.three,
  },
  footerNoImage: {
    marginHorizontal: Spacing.three,
    marginBottom: Spacing.three,
    borderRadius: BorderRadius.md,
  },
  footerText: { flex: 1, gap: 2 },
  endSpacer: { height: Spacing.three },
  host: { fontSize: 11, lineHeight: 14, fontWeight: "600", letterSpacing: 0.4 },
  headline: { fontWeight: "700", fontSize: 15, lineHeight: 20 },
  description: { fontSize: 13, lineHeight: 18 },
  cta: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingLeft: Spacing.three,
    paddingRight: Spacing.two + 2,
    paddingVertical: Spacing.two,
    borderRadius: BorderRadius.full,
    maxWidth: 150,
  },
  ctaText: {
    color: BrandColors.white,
    fontWeight: "700",
    fontSize: 13,
    lineHeight: 18,
    flexShrink: 1,
  },

  // ── Post variant (mirrors PostItem) ──
  postRow: {
    flexDirection: "row",
    gap: 12,
    width: "100%",
    maxWidth: 720,
    alignSelf: "center",
    paddingHorizontal: Spacing.three,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  avatarCol: { width: AVATAR_SIZE, flexShrink: 0, paddingTop: 1, alignItems: "center" },
  avatar: {
    width: AVATAR_SIZE,
    height: AVATAR_SIZE,
    borderRadius: AVATAR_SIZE / 2,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  avatarFallback: {
    borderWidth: 0,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarInitials: { fontSize: AVATAR_SIZE * 0.42, fontWeight: "700" },
  postBody: { flex: 1, minWidth: 0, gap: 4 },
  postHeader: { flexDirection: "row", alignItems: "center", gap: 7, minHeight: 24 },
  postName: { fontSize: 15, fontWeight: "700", lineHeight: 21, flexShrink: 1 },
  sponsoredTag: { flexDirection: "row", alignItems: "center", gap: 4, flexShrink: 0 },
  postTime: { fontSize: 13, fontWeight: "400", lineHeight: 20 },
  postTitle: { fontSize: 17, fontWeight: "700", lineHeight: 24, marginTop: 3 },
  postText: { fontSize: 15, fontWeight: "400", lineHeight: 23 },
  mediaWrap: { marginTop: 10, width: "100%" },
  postImage: {
    width: "100%",
    maxHeight: MEDIA_MAX_HEIGHT,
    borderRadius: MEDIA_RADIUS,
  },
  linkLine: { fontSize: 12, fontWeight: "500", lineHeight: 16, marginTop: 8 },
  ctaButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    alignSelf: "stretch",
    gap: 6,
    marginTop: 8,
    paddingVertical: 10,
    paddingHorizontal: Spacing.three,
    borderWidth: 1.5,
    borderRadius: BorderRadius.full,
  },
  ctaButtonText: { fontSize: 14, fontWeight: "700", flexShrink: 1 },
  postActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 20,
    marginTop: 8,
    marginLeft: -4,
    paddingTop: 4,
  },
  action: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: 36,
    paddingHorizontal: 4,
    borderRadius: BorderRadius.full,
  },
  actionPressed: { opacity: 0.55 },
});
