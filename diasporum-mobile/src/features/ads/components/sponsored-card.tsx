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
 *   name, an always-visible "Ad" label, and a "···" menu where a post shows
 *   its menu. Media and destination render as one rounded link card (image
 *   on top, host + title strip beneath), like a Threads ad.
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
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { BrandColors } from "@/shared/theme/colors";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import type { AdSlot } from "../types/ads-types";
import { adDestination, logoUrl, primaryImageUrl } from "../utils/ad-destination";
import { AppAlert } from "@/shared/components/app-alert";
import { PhotoViewerModal } from "@/shared/components/photo-viewer-modal";
import { LanguagePickerSheet } from "@/features/feed/components/language-picker-sheet";
import { usePostTranslation } from "@/features/feed/hooks/use-post-translation";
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

/** Advertiser identity as a circular avatar, like a post's author photo. */
function AdvertiserLogo({ uri, name }: { uri: string | null; name: string | null }) {
  const theme = useTheme();
  const [failedUri, setFailedUri] = useState<string | null>(null);
  const shown = uri && uri !== failedUri ? uri : null;
  const letters = initials(name);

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

export function SponsoredCard({ variant = "card", ...props }: Props) {
  return variant === "post" ? <SponsoredPostSlot {...props} /> : <SponsoredCardSlot {...props} />;
}

type SlotProps = Omit<Props, "variant">;

// ── Post variant ─────────────────────────────────────────────────────────────
// Layout constants mirror PostItem (features/feed/components/post-item.tsx).
const MEDIA_RADIUS = 16;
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
  const [menuOpen, setMenuOpen] = useState(false);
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
  // Any post-backed ad keeps its real engagement row and only shows a CTA
  // the advertiser explicitly set; the rest fall back to a default.
  const engagementPostId = slot.engagementPostId;
  // The backing post is a real FEED_POST — its body is what gets translated
  // (the creative editor syncs primary_text into it). Idle when the ad has
  // no backing post or no text; the button never renders then.
  const tx = usePostTranslation(engagementPostId ?? "", slot.primaryText);
  const ctaLabel =
    slot.callToActionLabel ??
    (tappable && !engagementPostId ? DEFAULT_CTA[destination.kind] : null);
  const advertiser = slot.advertiserName ?? "Sponsored";
  const title = slot.headline ?? slot.description;
  const host = destination.kind === "external" ? hostOf(destination.url) : null;
  // The link card's title strip — hidden for post-backed ads, which carry
  // the real post's engagement row instead of a destination card.
  const linkTitle = engagementPostId ? null : slot.description;
  const linkFooter =
    host || linkTitle ? (
      <>
        {host ? (
          <ThemedText style={styles.linkHost} themeColor="textSecondary" numberOfLines={1}>
            {host}
          </ThemedText>
        ) : null}
        {linkTitle ? (
          <ThemedText style={styles.linkTitle} numberOfLines={2}>
            {linkTitle}
          </ThemedText>
        ) : null}
      </>
    ) : null;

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
        <AdvertiserLogo uri={logoUrl(slot)} name={slot.advertiserName} />
      </View>

      <View style={styles.postBody}>
        {/* Header: advertiser ······ [Ad badge] ··· (badge pushed right,
            menu keeps its spot as the last control) */}
        <View style={styles.postHeader}>
          <ThemedText style={styles.postName} numberOfLines={1}>
            {advertiser}
          </ThemedText>
          <View
            style={[styles.adBadge, { backgroundColor: theme.warningSurface }]}
          >
            <ThemedText style={[styles.adBadgeText, { color: theme.warning }]}>
              Ad
            </ThemedText>
          </View>
          <Pressable
            onPress={() => setMenuOpen(true)}
            hitSlop={8}
            style={({ pressed }) => [styles.moreBtn, pressed && styles.actionPressed]}
            accessibilityRole="button"
            accessibilityLabel="Ad options"
            testID="sponsored-menu"
          >
            <Ionicons name="ellipsis-horizontal" size={18} color={theme.textSecondary} />
          </Pressable>
        </View>

        {slot.headline ? (
          <ThemedText style={styles.postTitle} numberOfLines={3}>
            {slot.headline}
          </ThemedText>
        ) : null}
        {tx.shownBody ? (
          <ThemedText style={styles.postText}>{tx.shownBody}</ThemedText>
        ) : null}
        {tx.translation ? (
          <Pressable
            onPress={tx.toggleOriginal}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel={
              tx.showOriginal
                ? `Show ${tx.languageName} translation`
                : "Show original post"
            }
            style={styles.txCaption}
          >
            <Ionicons name="language" size={13} color={theme.textSecondary} />
            <ThemedText
              style={[styles.txCaptionText, { color: theme.textSecondary }]}
            >
              {tx.showOriginal
                ? `Show ${tx.languageName} translation`
                : `Translated to ${tx.languageName} · Show original`}
            </ThemedText>
          </Pressable>
        ) : null}

        {/* Link card — creative and destination in one rounded card (media
            on top, host + title strip beneath), like a Threads ad. Only the
            footer strip records the click; the image opens the viewer. */}
        {image || linkFooter ? (
          <View
            style={[
              styles.linkCard,
              { borderColor: theme.divider, backgroundColor: theme.backgroundElement },
            ]}
          >
            {image ? (
              <Pressable
                onPress={() => setViewerOpen(true)}
                accessibilityRole="imagebutton"
                accessibilityLabel="View image full screen"
                testID="sponsored-media"
              >
                <Image
                  source={{ uri: image }}
                  style={[
                    styles.linkCardImage,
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
            {linkFooter ? (
              tappable ? (
                <Pressable
                  onPress={open}
                  style={({ pressed }) => [
                    styles.linkCardFooter,
                    image && styles.linkCardFooterAttached,
                    image && { borderTopColor: theme.divider },
                    pressed && { backgroundColor: theme.pressed },
                  ]}
                  accessibilityRole="link"
                  accessibilityLabel={`Open ${host ?? "link"}`}
                  testID="sponsored-link"
                >
                  {linkFooter}
                </Pressable>
              ) : (
                <View
                  style={[
                    styles.linkCardFooter,
                    image && styles.linkCardFooterAttached,
                    image && { borderTopColor: theme.divider },
                  ]}
                >
                  {linkFooter}
                </View>
              )
            ) : null}
          </View>
        ) : null}
        {image ? (
          <PhotoViewerModal
            visible={viewerOpen}
            mediaIds={[image]}
            resolve={resolveUrl}
            onClose={() => setViewerOpen(false)}
          />
        ) : null}
        {ctaLabel && tappable ? (
          <Pressable
            onPress={open}
            style={({ pressed }) => [
              styles.ctaButton,
              { borderColor: theme.border },
              pressed && { backgroundColor: theme.pressed },
            ]}
            accessibilityRole="link"
            accessibilityLabel={ctaLabel}
            testID="sponsored-cta"
          >
            <ThemedText style={styles.ctaButtonText} numberOfLines={1}>
              {ctaLabel}
            </ThemedText>
            <Ionicons
              name={destination.kind === "external" ? "open-outline" : "chevron-forward"}
              size={14}
              color={theme.textSecondary}
            />
          </Pressable>
        ) : null}

        {engagementPostId ? (
          <SponsoredPostActions
            postId={engagementPostId}
            variant="post"
            translate={
              slot.primaryText
                ? {
                    onPress: tx.openSheet,
                    active: !!tx.translation && !tx.showOriginal,
                    disabled: tx.busy,
                  }
                : undefined
            }
          />
        ) : (
          // A creative with no backing post has nothing to like, reply to or
          // save — sharing is the only real action.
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

        <LanguagePickerSheet
          visible={tx.sheetOpen}
          languages={tx.languages ?? []}
          selectedCode={tx.selected}
          onSelect={tx.select}
          onClose={tx.closeSheet}
          loading={tx.listLoading}
          error={tx.listError}
          onRetry={tx.loadLanguages}
        />
        <AppAlert {...tx.alertProps} />
        <AppAlert
          visible={menuOpen}
          title="Sponsored"
          message={`You're seeing this ad from ${advertiser}.`}
          icon="megaphone-outline"
          onDismiss={() => setMenuOpen(false)}
          actions={[
            {
              label: "Ad preferences",
              onPress: () => router.push("/(app)/settings/security" as never),
            },
            { label: "Close", style: "cancel" },
          ]}
        />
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
  // A post-backed ad carries the post's own engagement row; inner buttons
  // handle their own taps, so they never trigger the card's ad-click open.
  const engagementPostId = slot.engagementPostId;
  const tx = usePostTranslation(engagementPostId ?? "", slot.primaryText);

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
          <ThemedText style={styles.label} themeColor="textSecondary">
            Sponsored
          </ThemedText>
        </View>
      </View>

      {tx.shownBody ? (
        <ThemedText style={styles.body} numberOfLines={4}>
          {tx.shownBody}
        </ThemedText>
      ) : null}
      {tx.translation ? (
        <Pressable
          onPress={tx.toggleOriginal}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel={
            tx.showOriginal
              ? `Show ${tx.languageName} translation`
              : "Show original post"
          }
          style={[styles.txCaption, styles.txCaptionCard]}
        >
          <Ionicons name="language" size={13} color={theme.textSecondary} />
          <ThemedText
            style={[styles.txCaptionText, { color: theme.textSecondary }]}
          >
            {tx.showOriginal
              ? `Show ${tx.languageName} translation`
              : `Translated to ${tx.languageName} · Show original`}
          </ThemedText>
        </Pressable>
      ) : null}

      {image ? (
        <View
          style={[
            styles.media,
            { backgroundColor: theme.backgroundElement, borderTopColor: theme.divider },
          ]}
        >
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
          style={[styles.footer, { borderTopColor: image ? theme.divider : "transparent" }]}
        >
          <View style={styles.footerText}>
            {host ? (
              <ThemedText style={styles.host} themeColor="textSecondary" numberOfLines={1}>
                {host}
              </ThemedText>
            ) : null}
            {slot.headline ? (
              <ThemedText style={styles.headline} numberOfLines={2}>
                {slot.headline}
              </ThemedText>
            ) : null}
            {slot.description ? (
              <ThemedText style={styles.description} themeColor="textSecondary" numberOfLines={2}>
                {slot.description}
              </ThemedText>
            ) : null}
          </View>
          {ctaLabel && tappable ? (
            <View style={[styles.cta, { borderColor: theme.border }]}>
              <ThemedText
                style={[styles.ctaText, { color: theme.text }]}
                numberOfLines={1}
              >
                {ctaLabel}
              </ThemedText>
              <Ionicons
                name={destination.kind === "external" ? "open-outline" : "chevron-forward"}
                size={14}
                color={theme.textSecondary}
              />
            </View>
          ) : null}
        </View>
      ) : null}
      {engagementPostId ? (
        <SponsoredPostActions
          postId={engagementPostId}
          translate={
            slot.primaryText
              ? {
                  onPress: tx.openSheet,
                  active: !!tx.translation && !tx.showOriginal,
                  disabled: tx.busy,
                }
              : undefined
          }
        />
      ) : null}
      {!image && !showFooter && !engagementPostId ? <View style={styles.endSpacer} /> : null}
      <LanguagePickerSheet
        visible={tx.sheetOpen}
        languages={tx.languages ?? []}
        selectedCode={tx.selected}
        onSelect={tx.select}
        onClose={tx.closeSheet}
        loading={tx.listLoading}
        error={tx.listError}
        onRetry={tx.loadLanguages}
      />
      <AppAlert {...tx.alertProps} />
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
  },
  pressed: { opacity: 0.88 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two + Spacing.one,
    paddingHorizontal: Spacing.two + Spacing.one,
    paddingTop: Spacing.two + Spacing.one,
  },
  logoImage: { width: "100%", height: "100%" },
  headerText: { flex: 1 },
  advertiser: { fontWeight: "600", fontSize: 15, lineHeight: 20 },
  label: { fontSize: 13, lineHeight: 18 },
  body: {
    paddingHorizontal: Spacing.two + Spacing.one,
    paddingTop: Spacing.two,
    fontSize: 15,
    lineHeight: 21,
  },
  media: {
    width: "100%",
    aspectRatio: SPONSORED_IMAGE_ASPECT,
    marginTop: Spacing.two + Spacing.one,
    borderTopWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  footer: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.three,
    paddingHorizontal: Spacing.two + Spacing.one,
    paddingVertical: Spacing.two + Spacing.one,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  footerText: { flex: 1, gap: 2 },
  endSpacer: { height: Spacing.three },
  host: { fontSize: 13, lineHeight: 18 },
  headline: { fontWeight: "600", fontSize: 15, lineHeight: 20 },
  description: { fontSize: 13, lineHeight: 18 },
  cta: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: Spacing.two + Spacing.one,
    minHeight: 32,
    borderWidth: 1,
    borderRadius: BorderRadius.full,
    maxWidth: 150,
  },
  ctaText: {
    fontWeight: "600",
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
    paddingHorizontal: Spacing.two,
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
  postName: { fontSize: 15, fontWeight: "600", lineHeight: 20, flexShrink: 1 },
  adBadge: {
    marginLeft: "auto",
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: BorderRadius.full,
  },
  adBadgeText: {
    fontSize: 11,
    fontWeight: "700",
    lineHeight: 14,
    letterSpacing: 0.4,
  },
  moreBtn: { paddingLeft: 8 },
  postTitle: { fontSize: 15, fontWeight: "600", lineHeight: 20, marginTop: 3 },
  postText: { fontSize: 15, fontWeight: "400", lineHeight: 22 },
  // Threads-style link card: media + destination strip in one rounded unit.
  linkCard: {
    marginTop: 10,
    width: "100%",
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: MEDIA_RADIUS,
    overflow: "hidden",
  },
  linkCardImage: { width: "100%", maxHeight: MEDIA_MAX_HEIGHT },
  linkCardFooter: { gap: 3, paddingHorizontal: 14, paddingVertical: 12 },
  linkCardFooterAttached: { borderTopWidth: StyleSheet.hairlineWidth },
  linkHost: { fontSize: 13, fontWeight: "400", lineHeight: 18 },
  linkTitle: { fontSize: 15, fontWeight: "600", lineHeight: 20 },
  txCaption: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    marginTop: 4,
    alignSelf: "flex-start",
  },
  txCaptionCard: { paddingHorizontal: Spacing.two + Spacing.one },
  txCaptionText: { fontSize: 12, fontWeight: "600", lineHeight: 16 },
  ctaButton: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 6,
    marginTop: 8,
    minHeight: 36,
    paddingHorizontal: Spacing.three,
    borderWidth: 1,
    borderRadius: BorderRadius.full,
  },
  ctaButtonText: { fontSize: 13, fontWeight: "600", flexShrink: 1 },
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
