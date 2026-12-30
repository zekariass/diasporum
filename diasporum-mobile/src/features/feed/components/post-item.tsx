/**
 * PostItem — polished, type-aware feed card.
 * Regular posts expose reactions and replies; polls keep the focus on voting
 * and use a distinct branded surface with share/save actions only.
 * Layout follows Figma "Post Row": name @handle · time, category badge, body,
 * then like / reply / share with save on the right. Follow sits on the avatar.
 */

import React, { useCallback, useEffect, useRef, useState } from "react";
import type { ComponentProps } from "react";
import {
  type AccessibilityActionEvent,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { useVideoPlayer, VideoView } from "expo-video";
import { ThemedText } from "@/components/themed-text";
import { useSession } from "@/core/session/session-provider";
import { createFeedApi } from "../services/feed-api";
import { createSocialApi } from "@/features/profile/services/social-api";
import { useTheme } from "@/hooks/use-theme";
import { useThemedStyles } from '@/hooks/use-themed-styles';
import { type ThemeTokens, StaticColors, blackAlpha } from '@/constants/theme';
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { SocialLayout, TextStyles } from "@/shared/theme/text-styles";
import type {
  FeedItem,
  MediaAttachment,
  Poll,
  ReactionKey,
} from "../types/feed-types";
import {
  getFeedMediaUrl,
  peekFeedMediaUrl,
  refreshFeedMediaUrl,
} from "../utils/media-cache";
import { timeAgo } from "../utils/time-ago";
import { AudioAttachment } from "./audio-attachment";
import { Avatar } from "./avatar";
import { HashtagText } from "./hashtag-text";
import { usePostTranslation } from "../hooks/use-post-translation";
import {
  TranslateGlyph,
  TranslationSheet,
  TranslationStatus,
  translateButtonProps,
} from "./translation-status";

import { MediaImage } from "./media-image";
import { PhotoViewerModal } from "@/shared/components/photo-viewer-modal";
import { PollCard } from "./poll-card";
import { displayNameFor, IdentityLine } from "@/shared/components/social/identity-line";
import { CategoryBadge, categoryAccent, showsCategoryBadge } from "@/shared/components/social/category-badge";
import { haptic } from "@/shared/utils/haptics";
import { useNow } from "@/hooks/use-now";
import { postShareUrl } from "@/core/linking/share-links";

const TYPE_LABEL: Record<string, string> = {
  ANNOUNCEMENT: "Announcement",
  COMMUNITY_HELP: "Community help",
  POLL: "Community poll",
  REEL: "Video",
};

const TYPE_ICON: Record<string, ComponentProps<typeof Ionicons>["name"]> = {
  ANNOUNCEMENT: "megaphone-outline",
  COMMUNITY_HELP: "hand-left-outline",
  POLL: "stats-chart",
  REEL: "play",
};

const TARGET_MODE_BADGE: Partial<Record<string, string>> = {
  ALL_SAME_ORIGIN: "Posted to all origin communities",
  ALL_SAME_CURRENT_COUNTRY: "Posted to all communities here",
};

const MEDIA_RADIUS = 12;
const MEDIA_MAX_HEIGHT = 320;
const MIN_RATIO = 0.56; // 9:16 portrait
const MAX_RATIO = 1.91; // wide landscape

/** Measured image aspect ratios — shared across mounts (feed → detail) so the
 * media frame keeps its real shape instead of resizing after the bitmap lands. */
const mediaRatios = new Map<string, number>();
/** Viewer→author follow state shared across mounts/screens; a fresh fetch
 * still runs on mount so stale entries correct themselves quickly. */
const followStates = new Map<string, boolean>();
/** Cap module-level caches so long sessions can't grow them without bound. */
function cacheSet<K, V>(map: Map<K, V>, key: K, value: V, max = 500) {
  if (map.size >= max && !map.has(key)) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
  map.set(key, value);
}
function clampRatio(w: number, h: number) {
  return Math.min(MAX_RATIO, Math.max(MIN_RATIO, w / h));
}

interface Props {
  item: FeedItem;
  isOwner?: boolean;
  /** Whether the row is currently viewable — gates video autoplay. */
  isViewable?: boolean;
  canManage?: boolean;
  onPress?: () => void;
  onComment?: () => void;
  onReact?: (r: ReactionKey) => void;
  onSave?: () => void;
  onEdit?: () => void;
  onDelete?: () => void;
  onPollVote?: (optionId: string, withdraw: boolean) => Promise<Poll>;
  onPollChange?: (poll: Poll) => void;
  onClosePoll?: () => void;
  onReport?: () => void;
  /** Community name for the boost screen. */
  communityName?: string;
  /** Author's origin country name (for boost audience picker). */
  originCountryName?: string;
  /** Author's current country name (for boost audience picker). */
  currentCountryName?: string;
  /**
   * row (default): flat timeline row with a hairline divider.
   * thread: Home's thread style — flat on the page, avatar column on the
   * left, name · time, category and menu on one line, the action row below,
   * and the whole post as one screen-reader element with custom actions.
   */
  variant?: "row" | "thread";
}

function compact(n: number): string {
  if (n <= 0) return "";
  if (n >= 1_000_000)
    return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, "")}K`;
  return String(n);
}

function fmtSize(bytes?: number | null): string {
  if (!bytes) return "Document";
  return bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function fmtDuration(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/**
 * Video attachment — Threads/X-style feed video. Autoplays muted while the
 * card is in view, pauses when scrolled away; the frame sizes to the clip's
 * real aspect and anchors left instead of letterboxing inside a fixed-height
 * box. No native control overlay — a mute chip and duration badge keep the
 * frame clean; tapping the video opens the post.
 */
function VideoAttachment({
  mediaId,
  durationMs,
  active = true,
  onPress,
}: {
  mediaId: string;
  durationMs?: number | null;
  /** Autoplay gate — feed rows pass their viewability. */
  active?: boolean;
  onPress?: () => void;
}) {
  const styles = useThemedStyles(createStyles);
  const { apiClient } = useSession();
  const [uri, setUri] = useState<string | null>(() =>
    peekFeedMediaUrl(mediaId),
  );
  const [muted, setMuted] = useState(true);
  const [containerW, setContainerW] = useState(0);
  const [ratio, setRatio] = useState(() => mediaRatios.get(mediaId) ?? 16 / 9);

  useEffect(() => {
    let cancelled = false;
    getFeedMediaUrl(apiClient, mediaId)
      .then((u) => !cancelled && setUri(u))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [apiClient, mediaId]);

  const player = useVideoPlayer(uri, (p) => {
    p.loop = true;
    p.muted = true;
  });

  // Read the real frame size once the track resolves so the box sizes to the
  // video instead of pillar-boxing it. Cached ratios keep revisits stable.
  useEffect(() => {
    const applySize = (size?: { width: number; height: number } | null) => {
      if (size?.width && size.height) {
        const r = clampRatio(size.width, size.height);
        cacheSet(mediaRatios, mediaId, r);
        setRatio(r);
      }
    };
    applySize(player.videoTrack?.size);
    const sub = player.addListener("videoTrackChange", ({ videoTrack }) =>
      applySize(videoTrack?.size),
    );
    return () => sub.remove();
  }, [player, mediaId]);

  // Autoplay on focus; release playback when the card leaves the viewport.
  useEffect(() => {
    if (active && uri) {
      player.play();
    } else {
      player.pause();
    }
  }, [active, uri, player]);

  useEffect(() => {
    // expo-video exposes mutable native player properties.
    // eslint-disable-next-line react-hooks/immutability
    player.muted = muted;
  }, [muted, player]);

  // Landscape clips fill the column; portrait clips keep their natural width
  // and stay anchored left — no centered block with black side bars.
  const height = Math.min(
    MEDIA_MAX_HEIGHT,
    containerW > 0 ? containerW / ratio : MEDIA_MAX_HEIGHT,
  );

  return (
    <View
      style={styles.videoWrap}
      onLayout={(e) => setContainerW(e.nativeEvent.layout.width)}
    >
      <View style={[styles.video, { height, width: height * ratio }]}>
        <VideoView
          player={player}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          nativeControls={false}
          accessibilityLabel="Post video"
        />
        {onPress ? (
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={onPress}
            accessibilityLabel="Open post"
          />
        ) : null}
        {durationMs ? (
          <View style={styles.videoBadge}>
            <ThemedText style={styles.videoBadgeText}>
              {fmtDuration(durationMs)}
            </ThemedText>
          </View>
        ) : null}
        <Pressable
          style={styles.videoMute}
          onPress={() => setMuted((m) => !m)}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={muted ? "Unmute video" : "Mute video"}
        >
          <Ionicons
            name={muted ? "volume-mute" : "volume-high"}
            size={15}
            color={StaticColors.white}
          />
        </Pressable>
      </View>
    </View>
  );
}

function DocumentChip({ attachment }: { attachment: MediaAttachment }) {
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  return (
    <View
      style={[styles.docChip, { backgroundColor: theme.backgroundElement }]}
      accessibilityLabel={`Document attachment, ${fmtSize(attachment.sizeBytes)}`}
    >
      <Ionicons
        name="document-text-outline"
        size={22}
        color={theme.brand}
      />
      <ThemedText style={styles.docText} themeColor="textSecondary">
        {fmtSize(attachment.sizeBytes)}
      </ThemedText>
    </View>
  );
}

/** Kind-aware media: image gallery, video player, audio player, document chip. */
/** Visual kind of an attachment. MIME type wins because sponsored backing
 * posts attach AD_CREATIVE media — one purpose for images and videos alike —
 * while purpose-only classification would render every ad visual as a
 * document chip. */
function mediaKind(m: MediaAttachment): "image" | "video" | "audio" | "document" {
  const mime = m.mimeType ?? "";
  if (mime.startsWith("image/")) return "image";
  if (mime.startsWith("video/")) return "video";
  if (mime.startsWith("audio/")) return "audio";
  if (m.purpose === "FEED_IMAGE") return "image";
  if (m.purpose === "FEED_VIDEO") return "video";
  if (m.purpose === "FEED_AUDIO") return "audio";
  return "document";
}

export function PostMedia({
  media,
  onImagePress,
  videoActive = true,
}: {
  media: MediaAttachment[];
  /** When set, image taps call this instead of opening the photo viewer. */
  onImagePress?: (index: number) => void;
  /** Autoplay gate for embedded videos — feed rows pass their viewability. */
  videoActive?: boolean;
}) {
  const styles = useThemedStyles(createStyles);
  const { apiClient } = useSession();
  const images = media.filter((m) => mediaKind(m) === "image");
  const others = media.filter((m) => mediaKind(m) !== "image");
  const firstImageId = images.length === 1 ? images[0].id : null;
  // aspectRatio keeps the frame at the photo's real shape from the first
  // layout — no measure pass, no post-load resize. Cached ratios (persisted
  // across mounts) make revisits flicker-free; onDimensions corrects the rest.
  const [ratio, setRatio] = useState(
    () => (firstImageId ? mediaRatios.get(firstImageId) : undefined) ?? 4 / 5,
  );
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);
  const onDimensions = (w: number, h: number) => {
    const r = clampRatio(w, h);
    if (firstImageId) cacheSet(mediaRatios, firstImageId, r);
    setRatio(r);
  };
  const resolveViewer = useCallback(
    (id: string) => getFeedMediaUrl(apiClient, id),
    [apiClient],
  );
  const refreshViewer = useCallback(
    (id: string) => refreshFeedMediaUrl(apiClient, id),
    [apiClient],
  );
  const pressImage = useCallback(
    (i: number) => (onImagePress ? onImagePress(i) : setViewerIndex(i)),
    [onImagePress],
  );

  return (
    <>
      {images.length === 1 && (
        <View style={styles.mediaWrap}>
          <Pressable
            onPress={() => pressImage(0)}
            accessibilityRole="imagebutton"
            accessibilityLabel={
              onImagePress ? "Open post" : "View photo full screen"
            }
          >
            <MediaImage
              mediaId={images[0].id}
              feed
              onDimensions={onDimensions}
              style={{
                width: "100%",
                aspectRatio: ratio,
                maxHeight: MEDIA_MAX_HEIGHT,
                borderRadius: MEDIA_RADIUS,
              }}
            />
          </Pressable>
        </View>
      )}
      {images.length > 1 && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.gallery}
          contentContainerStyle={styles.galleryContent}
        >
          {images.map((m, i) => (
            <Pressable
              key={m.id}
              onPress={() => pressImage(i)}
              accessibilityRole="imagebutton"
              accessibilityLabel={
                onImagePress
                  ? "Open post"
                  : `View photo ${i + 1} of ${images.length}`
              }
            >
              <MediaImage mediaId={m.id} feed style={styles.galleryItem} />
            </Pressable>
          ))}
        </ScrollView>
      )}
      <PhotoViewerModal
        visible={viewerIndex !== null}
        mediaIds={images.map((m) => m.id)}
        resolve={resolveViewer}
        refresh={refreshViewer}
        initialIndex={viewerIndex ?? 0}
        onClose={() => setViewerIndex(null)}
      />
      {others.map((m) =>
        mediaKind(m) === "audio" ? (
          <AudioAttachment
            key={m.id}
            mediaId={m.id}
            durationMs={m.durationMs}
          />
        ) : mediaKind(m) === "video" ? (
          <VideoAttachment
            key={m.id}
            mediaId={m.id}
            durationMs={m.durationMs}
            active={videoActive}
            onPress={onImagePress ? () => onImagePress(0) : undefined}
          />
        ) : (
          <DocumentChip key={m.id} attachment={m} />
        ),
      )}
    </>
  );
}

export const PostItem = React.memo(function PostItem({
  item,
  isOwner = false,
  isViewable = true,
  canManage = isOwner,
  onPress,
  onComment,
  onReact,
  onSave,
  onEdit,
  onDelete,
  onPollVote,
  onPollChange,
  onClosePoll,
  onReport,
  communityName,
  originCountryName,
  currentCountryName,
  variant = "row",
}: Props) {
  const styles = useThemedStyles(createStyles);
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuPos, setMenuPos] = useState({ top: 0, left: 0 });
  const moreRef = useRef<React.ComponentRef<typeof Pressable>>(null);
  const { width: winW, height: winH } = useWindowDimensions();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const theme = useTheme();
  const { apiClient, session } = useSession();
  const now = useNow();
  const socialApi = React.useMemo(() => createSocialApi(apiClient), [apiClient]);
  const feedApi = React.useMemo(() => createFeedApi(apiClient), [apiClient]);
  const tx = usePostTranslation(item.sourceId, item.body, item.title);
  const typeLabel = TYPE_LABEL[item.contentType];
  const helpKind = item.payload?.helpKind as string | undefined;
  const helpStatus = item.payload?.helpStatus as string | undefined;
  const categoryName = item.payload?.categoryName as string | undefined;
  const isPoll = item.contentType === "POLL";
  const poll = isPoll ? item.payload.poll : undefined;
  const typeIcon = TYPE_ICON[item.contentType];
  const targetBadge =
    item.targetMode === "SELECTED_COMMUNITIES"
      ? `Posted to ${item.targetCommunityIds.length} communities`
      : item.targetMode !== "SINGLE_COMMUNITY"
        ? TARGET_MODE_BADGE[item.targetMode]
        : null;
  const authorId = item.author?.id ?? null;
  // The signed-in user's own posts show their current name and photo, so an
  // edit shows up at once instead of after the list is next refetched.
  const me = authorId != null && authorId === session?.me?.id ? session?.profile : null;
  const authorName = me?.displayName ?? item.author?.displayName;
  const authorUsername = me?.username ?? item.author?.username;
  const authorMediaId = me ? me.avatarMediaId : item.author?.avatarMediaId;
  const handle = authorUsername ?? authorName ?? "member";
  const reacted = !!item.viewerReaction;
  const isOwn = isOwner || (authorId != null && authorId === session?.me.id);
  const [following, setFollowing] = useState<boolean | null>(() =>
    authorId ? (followStates.get(authorId) ?? null) : null,
  );
  const [followBusy, setFollowBusy] = useState(false);

  useEffect(() => {
    if (!authorId || isOwn) return;
    let cancelled = false;
    socialApi
      .relationship(authorId)
      .then((r) => {
        cacheSet(followStates, authorId, r.following);
        if (!cancelled) setFollowing(r.following);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [socialApi, authorId, isOwn]);

  const followAuthor = useCallback(() => {
    if (!authorId || following !== false || followBusy) return;
    setFollowBusy(true);
    setFollowing(true);
    cacheSet(followStates, authorId, true);
    socialApi
      .follow(authorId)
      .catch(() => {
        setFollowing(false);
        cacheSet(followStates, authorId, false);
      })
      .finally(() => setFollowBusy(false));
  }, [socialApi, authorId, following, followBusy]);

  const share = () => {
    // Track the share so the count updates in place via feed-updates; the
    // system sheet opens regardless of the tracking call's result.
    void feedApi.sharePost(item.sourceId, "SYSTEM_SHARE").catch(() => {});
    const link = postShareUrl(item.sourceId);
    void Share.share({
      message: item.body
        ? `${item.body.slice(0, 140)}\n${link}`
        : `Check this out on Diasporum\n${link}`,
    });
  };
  const closeMenu = () => {
    setMenuOpen(false);
    setConfirmDelete(false);
    setConfirmClose(false);
  };
  const openMenu = () => {
    // Fallback position — refined by measureInWindow the same frame it returns
    setMenuPos({ top: Math.max(8, winH * 0.3), left: Math.max(8, winW - 208) });
    setMenuOpen(true);
    moreRef.current?.measureInWindow?.(
      (x: number, y: number, w: number, h: number) => {
        const MENU_W = 200;
        const MENU_H = 240;
        const left = Math.min(Math.max(8, x + w - MENU_W), winW - MENU_W - 8);
        const below = y + h + 4;
        const top = below + MENU_H > winH ? Math.max(8, y - MENU_H - 4) : below;
        setMenuPos({ top, left });
      },
    );
  };

  const thread = variant === "thread";
  const openProfile =
    authorId && !isOwn
      ? () => router.push(`/(app)/people/${authorId}` as never)
      : undefined;
  const toggleMenu = () => (menuOpen ? closeMenu() : openMenu());
  const like = () => {
    // A light tap only when liking, not when taking it back.
    if (!reacted) haptic.light();
    onReact?.("LIKE");
  };
  const save = () => {
    haptic.selection();
    onSave?.();
  };
  const openCta =
    item.ctaUrl && item.ctaLabel
      ? () => {
          Linking.openURL(item.ctaUrl!).catch(() => {});
        }
      : undefined;
  const showCategory = !helpKind && showsCategoryBadge(categoryName);
  const time = timeAgo(item.publishedAt, now);

  const avatar = (
    <Pressable
      onPress={openProfile}
      disabled={!openProfile}
      accessibilityRole={openProfile ? "link" : undefined}
      accessibilityLabel={openProfile ? `Open ${handle}'s profile` : undefined}
    >
      <Avatar
        name={authorName ?? authorUsername}
        mediaId={authorMediaId}
        userId={item.author?.id}
        size={SocialLayout.avatarFeed}
        badgeSlot={!isOwn}
        badge={!isOwn && following === false ? "follow" : null}
        onBadgePress={followBusy ? undefined : followAuthor}
        badgeLabel={`Follow ${handle}`}
      />
    </Pressable>
  );

  const typeBadges = (
    <>
      {/* Type badge gives special content a clear visual identity. */}
      {/* A "Polls" category badge already says it is a poll. */}
      {typeLabel && !(isPoll && categoryName && categoryAccent(categoryName) === "Polls") ? (
        <View
          style={[
            styles.typeBadge,
            {
              backgroundColor: isPoll
                ? theme.brand
                : theme.brandSubtle,
            },
          ]}
        >
          {typeIcon ? (
            <Ionicons
              name={typeIcon}
              size={13}
              color={isPoll ? theme.textOnBrand : theme.brand}
            />
          ) : null}
          <ThemedText
            style={[
              styles.typeLabel,
              { color: isPoll ? theme.textOnBrand : theme.brand },
            ]}
          >
            {typeLabel}
            {helpKind
              ? ` · ${helpKind === "REQUEST" ? "Requesting help" : "Offering help"}`
              : ""}
            {helpStatus && helpStatus !== "OPEN"
              ? ` · ${helpStatus.toLowerCase()}`
              : ""}
          </ThemedText>
        </View>
      ) : null}

      {/* Multi-community targeting badge — distinct from the type badge so both can stack. */}
      {targetBadge ? (
        <View
          style={[
            styles.typeBadge,
            { backgroundColor: theme.backgroundElement },
          ]}
        >
          <Ionicons
            name="globe-outline"
            size={13}
            color={theme.textSecondary}
          />
          <ThemedText style={[styles.typeLabel, { color: theme.textSecondary }]}>
            {targetBadge}
          </ThemedText>
        </View>
      ) : null}
    </>
  );

  const content = (
    <>
      {/* Title + body */}
      {tx.shownTitle ? (
        <ThemedText style={styles.title} numberOfLines={3}>
          {tx.shownTitle}
        </ThemedText>
      ) : null}
      {tx.shownBody && !poll ? (
        <HashtagText body={tx.shownBody} style={styles.text} />
      ) : null}
      {!poll ? <TranslationStatus tx={tx} /> : null}
      {poll ? (
        <PollCard
          poll={poll}
          onVote={onPollVote}
          onChange={onPollChange}
          flat
        />
      ) : null}

      {/* Media — kind-aware: images, video, audio, documents */}
      {item.media.length > 0 ? (
        <PostMedia
          media={item.media}
          onImagePress={onPress}
          videoActive={isViewable}
        />
      ) : item.mediaIds.length > 0 ? (
        <PostMedia
          media={item.mediaIds.map((id) => ({
            id,
            purpose: "FEED_IMAGE",
            mimeType: null,
            durationMs: null,
            sizeBytes: null,
          }))}
          onImagePress={onPress}
          videoActive={isViewable}
        />
      ) : null}

      {/* Tag chips — explicit tags that may not appear in the body text */}
      {item.tags.length > 0 && (
        <View style={styles.tagRow}>
          {item.tags.map((t) => (
            <Pressable
              key={t}
              onPress={() =>
                router.push({
                  pathname: "/(app)/posts/tag/[tag]",
                  params: { tag: t.toLowerCase() },
                })
              }
              accessibilityRole="link"
              accessibilityLabel={`Hashtag ${t}`}
            >
              <ThemedText style={styles.tag}>#{t}</ThemedText>
            </Pressable>
          ))}
        </View>
      )}

      {/* CTA button — optional link under the post body */}
      {openCta ? (
        <Pressable
          onPress={openCta}
          accessibilityRole="button"
          accessibilityLabel={item.ctaLabel ?? undefined}
          style={[styles.ctaButton, { borderColor: theme.brand }]}
        >
          <ThemedText style={[styles.ctaButtonText, { color: theme.brand }]}>
            {item.ctaLabel}
          </ThemedText>
          <Ionicons name="open-outline" size={14} color={theme.brand} />
        </Pressable>
      ) : null}
    </>
  );

  const menu = (
    // Overflow menu — anchored to the ⋯ button via a transparent modal
    <Modal
      visible={menuOpen}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={closeMenu}
    >
      <Pressable
        style={styles.menuBackdrop}
        onPress={closeMenu}
        accessibilityLabel="Close menu"
      />
      <View
        style={[
          styles.menu,
          {
            backgroundColor: theme.backgroundElement,
            borderColor: theme.border,
            top: menuPos.top,
            left: menuPos.left,
          },
        ]}
      >
        {confirmDelete || confirmClose ? (
          <>
            <ThemedText style={styles.confirmText}>
              {confirmClose
                ? "Close this poll? This cannot be undone."
                : "Delete this post?"}
            </ThemedText>
            <View style={styles.confirmRow}>
              <Pressable
                onPress={closeMenu}
                style={styles.confirmBtn}
                accessibilityLabel={
                  confirmClose ? "Cancel close" : "Cancel delete"
                }
              >
                <ThemedText style={{ color: theme.textSecondary }}>
                  Cancel
                </ThemedText>
              </Pressable>
              <Pressable
                onPress={() => {
                  closeMenu();
                  if (confirmClose) onClosePoll?.();
                  else onDelete?.();
                }}
                style={[styles.confirmBtn, styles.deleteBtn]}
                accessibilityLabel={
                  confirmClose ? "Confirm close poll" : "Confirm delete"
                }
              >
                <ThemedText style={styles.deleteBtnText}>
                  {confirmClose ? "Close poll" : "Delete"}
                </ThemedText>
              </Pressable>
            </View>
          </>
        ) : (
          <>
            {canManage && onEdit ? (
              <Pressable
                onPress={() => {
                  closeMenu();
                  onEdit();
                }}
                style={styles.menuItem}
                accessibilityLabel="Edit post"
              >
                <Ionicons
                  name="create-outline"
                  size={18}
                  color={theme.text}
                />
                <ThemedText style={styles.menuText}>Edit</ThemedText>
              </Pressable>
            ) : null}
            {isOwn && !isPoll ? (
              <Pressable
                onPress={() => {
                  closeMenu();
                  const title = item.title?.trim() || (item.body ?? "").split("\n").find((l) => l.trim())?.slice(0, 80)?.trim() || "";
                  const params = new URLSearchParams({ postId: item.sourceId });
                  if (title) params.set("postTitle", title);
                  if (communityName) params.set("communityName", communityName);
                  if (originCountryName) params.set("originCountry", originCountryName);
                  if (currentCountryName) params.set("currentCountry", currentCountryName);
                  router.push(`/(app)/ads/boost?${params.toString()}` as never);
                }}
                style={styles.menuItem}
                accessibilityLabel="Boost post"
              >
                <Ionicons
                  name="rocket-outline"
                  size={18}
                  color={theme.brand}
                />
                <ThemedText style={[styles.menuText, { color: theme.brand }]}>
                  Boost
                </ThemedText>
              </Pressable>
            ) : null}
            {canManage && onDelete ? (
              <Pressable
                onPress={() => setConfirmDelete(true)}
                style={styles.menuItem}
                accessibilityLabel="Delete post"
              >
                <Ionicons
                  name="trash-outline"
                  size={18}
                  color={theme.error}
                />
                <ThemedText
                  style={[styles.menuText, { color: theme.error }]}
                >
                  Delete
                </ThemedText>
              </Pressable>
            ) : null}
            {canManage && poll?.status === "ACTIVE" && onClosePoll ? (
              <Pressable
                onPress={() => setConfirmClose(true)}
                style={styles.menuItem}
                accessibilityLabel="Close poll"
              >
                <Ionicons
                  name="lock-closed-outline"
                  size={18}
                  color={theme.text}
                />
                <ThemedText style={styles.menuText}>Close poll</ThemedText>
              </Pressable>
            ) : null}
            {!isOwner && onReport ? (
              <Pressable
                onPress={() => {
                  closeMenu();
                  onReport();
                }}
                style={styles.menuItem}
                accessibilityLabel={isPoll ? "Report poll" : "Report post"}
              >
                <Ionicons
                  name="flag-outline"
                  size={18}
                  color={theme.error}
                />
                <ThemedText
                  style={[styles.menuText, { color: theme.error }]}
                >
                  Report
                </ThemedText>
              </Pressable>
            ) : null}
          </>
        )}
      </View>
    </Modal>
  );

  // Polls are voting surfaces, not discussion/reaction posts.
  const likeButton = isPoll ? null : (
    <Pressable
      onPress={like}
      style={({ pressed }) => [
        styles.action,
        pressed && styles.actionPressed,
      ]}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={reacted ? "Unlike" : "Like"}
    >
      <Ionicons
        name={reacted ? "heart" : "heart-outline"}
        size={20}
        color={reacted ? theme.like : theme.textSecondary}
      />
      <ThemedText
        style={[
          styles.count,
          { color: reacted ? theme.like : theme.textSecondary },
        ]}
      >
        {compact(item.reactionCount)}
      </ThemedText>
    </Pressable>
  );

  const replyButton = isPoll ? null : (
    <Pressable
      onPress={onComment}
      style={({ pressed }) => [
        styles.action,
        pressed && styles.actionPressed,
      ]}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={`${item.commentCount} replies`}
    >
      <Ionicons
        name="chatbubble-outline"
        size={20}
        color={theme.textSecondary}
      />
      <ThemedText
        style={[styles.count, { color: theme.textSecondary }]}
      >
        {compact(item.commentCount)}
      </ThemedText>
    </Pressable>
  );

  const shareButton = (
    <Pressable
      onPress={share}
      style={({ pressed }) => [
        styles.action,
        isPoll ? styles.pollAction : thread && styles.shareAction,
        pressed && styles.actionPressed,
      ]}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel="Share post"
    >
      <Ionicons
        name="paper-plane-outline"
        size={20}
        color={theme.textSecondary}
      />
      <ThemedText
        style={[styles.count, { color: theme.textSecondary }]}
      >
        {isPoll ? "Share" : compact(item.shareCount)}
      </ThemedText>
    </Pressable>
  );

  const translateButton =
    item.body && !isPoll ? (
      // Ghost icon inline with the other actions — one tap translates
      // into the member's language, long-press chooses another.
      <Pressable
        {...translateButtonProps(tx)}
        style={({ pressed }) => [
          styles.action,
          pressed && styles.actionPressed,
        ]}
        hitSlop={8}
      >
        <TranslateGlyph tx={tx} />
      </Pressable>
    ) : null;

  const saveButton = (
    // Save/Bookmark — pinned to the right edge (just before Share on cards).
    <Pressable
      onPress={save}
      style={({ pressed }) => [
        styles.action,
        styles.saveAction,
        pressed && styles.actionPressed,
      ]}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={item.saved ? "Unsave post" : "Save post"}
    >
      <Ionicons
        name={item.saved ? "bookmark" : "bookmark-outline"}
        size={20}
        color={item.saved ? theme.text : theme.textSecondary}
      />
    </Pressable>
  );

  if (thread) {
    // The card is one screen-reader element (its nested buttons are hidden
    // inside it), so every action is offered as a custom action instead.
    // Polls stay a plain container: their options must stay reachable.
    const name = displayNameFor(authorName, authorUsername);
    const a11yActions = isPoll
      ? undefined
      : [
          { name: "like", label: reacted ? "Unlike" : "Like" },
          { name: "reply", label: "Reply" },
          ...(item.body ? [{ name: "translate", label: "Translate post" }] : []),
          { name: "save", label: item.saved ? "Unsave post" : "Save post" },
          { name: "share", label: "Share post" },
          { name: "options", label: "Post options" },
          ...(isOwn ? [{ name: "boost", label: "Boost post" }] : []),
          ...(openProfile ? [{ name: "profile", label: `Open ${handle}'s profile` }] : []),
          ...(openCta ? [{ name: "link", label: item.ctaLabel ?? "Open link" }] : []),
        ];
    const onA11yAction = (event: AccessibilityActionEvent) => {
      switch (event.nativeEvent.actionName) {
        case "like":
          return like();
        case "reply":
          return onComment?.();
        case "translate":
          return tx.press();
        case "save":
          return save();
        case "share":
          return share();
        case "options":
          return openMenu();
        case "boost": {
          const title = item.title?.trim() || (item.body ?? "").split("\n").find((l) => l.trim())?.slice(0, 80)?.trim() || "";
          const bp = new URLSearchParams({ postId: item.sourceId });
          if (title) bp.set("postTitle", title);
          if (communityName) bp.set("communityName", communityName);
          if (originCountryName) bp.set("originCountry", originCountryName);
          if (currentCountryName) bp.set("currentCountry", currentCountryName);
          return router.push(`/(app)/ads/boost?${bp.toString()}` as never);
        }
        case "profile":
          return openProfile?.();
        case "link":
          return openCta?.();
      }
    };
    return (
      <Pressable
        onPress={isPoll ? undefined : onPress}
        style={({ pressed }) => [
          styles.thread,
          { borderBottomColor: theme.borderSubtle },
          pressed && !isPoll && styles.threadPressed,
        ]}
        testID={isPoll ? "poll-post-card" : "post-card"}
        accessible={!isPoll}
        accessibilityRole={isPoll ? undefined : "button"}
        accessibilityLabel={
          isPoll
            ? undefined
            : [
                `${name}, ${time}`,
                showCategory ? categoryName : null,
                tx.shownTitle,
                tx.shownBody,
              ]
                .filter(Boolean)
                .join(". ")
        }
        accessibilityHint={isPoll ? undefined : "Opens the post"}
        accessibilityActions={a11yActions}
        onAccessibilityAction={isPoll ? undefined : onA11yAction}
      >
        <View style={styles.avatarCol}>{avatar}</View>
        <View style={styles.body}>
          <View style={styles.threadHeader}>
            <ThemedText style={styles.threadIdentity} numberOfLines={1}>
              <ThemedText style={TextStyles.name}>{name}</ThemedText>
              <ThemedText style={TextStyles.caption} themeColor="textSecondary">
                {`  ${time}`}
              </ThemedText>
            </ThemedText>
            {showCategory ? (
              <View style={styles.threadPill}>
                <CategoryBadge name={categoryName} />
              </View>
            ) : null}
            <Pressable
              ref={moreRef}
              onPress={toggleMenu}
              hitSlop={12}
              accessibilityRole="button"
              accessibilityLabel="Post options"
              style={styles.threadMore}
            >
              <Ionicons
                name="ellipsis-horizontal"
                size={20}
                color={theme.textSecondary}
              />
            </Pressable>
          </View>

          {typeBadges}
          {content}
          {menu}

          <View style={[styles.actions, isPoll && styles.pollActions]}>
            {isPoll ? (
              <>
                {shareButton}
                {saveButton}
              </>
            ) : (
              <>
                {likeButton}
                {replyButton}
                {translateButton}
                {saveButton}
                {shareButton}
              </>
            )}
          </View>

          <TranslationSheet tx={tx} />
        </View>
      </Pressable>
    );
  }

  return (
    <Pressable
      onPress={isPoll ? undefined : onPress}
      style={({ pressed }) => [
        styles.row,
        {
          backgroundColor: theme.background,
          borderBottomColor: theme.divider,
        },
        pressed && styles.rowPressed,
      ]}
      testID={isPoll ? "poll-post-card" : "post-card"}
      accessibilityRole={isPoll ? undefined : "button"}
    >
      {/* Avatar column */}
      <View style={styles.avatarCol}>{avatar}</View>

      {/* Content column */}
      <View style={styles.body}>
        <IdentityLine
          displayName={authorName}
          username={authorUsername}
          time={time}
          onMore={toggleMenu}
          moreRef={moreRef}
        />

        {typeBadges}

        {showCategory ? <CategoryBadge name={categoryName} /> : null}

        {content}
        {menu}

        <View style={[styles.actions, isPoll && styles.pollActions]}>
          {likeButton}
          {replyButton}
          {shareButton}
          {translateButton}
          {saveButton}
        </View>

        <TranslationSheet tx={tx} />
      </View>
    </Pressable>
  );
});

const createStyles = (theme: ThemeTokens) => StyleSheet.create({
  row: {
    flexDirection: "row",
    gap: SocialLayout.avatarGap,
    width: "100%",
    maxWidth: 720,
    alignSelf: "center",
    paddingHorizontal: SocialLayout.gutter,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  rowPressed: { opacity: 0.7 },
  // Thread style: flat on the page, a hairline between posts, the avatar in
  // a left column and everything else in the text column beside it.
  thread: {
    flexDirection: "row",
    gap: SocialLayout.avatarGap,
    width: "100%",
    maxWidth: 720,
    alignSelf: "center",
    paddingHorizontal: SocialLayout.gutter,
    paddingTop: Spacing.three,
    paddingBottom: Spacing.two,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  threadPressed: { opacity: 0.7 },
  threadHeader: { flexDirection: "row", alignItems: "center", gap: Spacing.two, minHeight: 24 },
  threadIdentity: { flex: 1, minWidth: 0 },
  threadPill: { flexShrink: 1, maxWidth: "40%" },
  threadMore: {
    width: 32,
    height: 32,
    alignItems: "center",
    justifyContent: "center",
    marginRight: -6,
  },
  avatarCol: { width: SocialLayout.avatarFeed, flexShrink: 0, paddingTop: 1, alignItems: "center" },
  body: { flex: 1, minWidth: 0, gap: 8 },
  category: { fontSize: 12, fontWeight: "400", lineHeight: 20, flexShrink: 1 },
  typeBadge: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 5,
    marginTop: 2,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: BorderRadius.full,
  },
  typeLabel: {
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 0.2,
    lineHeight: 14,
  },
  title: { fontSize: 17, fontWeight: "600", lineHeight: 22 },
  ctaButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    alignSelf: "flex-start",
    gap: 6,
    marginTop: 8,
    paddingVertical: 7,
    paddingHorizontal: 14,
    borderWidth: 1.5,
    borderRadius: BorderRadius.full,
  },
  ctaButtonText: { fontSize: 14, fontWeight: "700" },
  text: { fontSize: 15, fontWeight: "400", lineHeight: 22 },
  mediaWrap: { marginTop: 10, width: "100%" },
  videoWrap: { marginTop: 10, width: "100%", alignItems: "flex-start" },
  video: {
    borderRadius: MEDIA_RADIUS,
    backgroundColor: StaticColors.black,
    overflow: "hidden",
  },
  videoBadge: {
    position: "absolute",
    left: 8,
    bottom: 8,
    backgroundColor: blackAlpha(0.6),
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  videoBadgeText: { color: StaticColors.white, fontSize: 11, fontWeight: "600" },
  videoMute: {
    position: "absolute",
    right: 8,
    bottom: 8,
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: blackAlpha(0.6),
    alignItems: "center",
    justifyContent: "center",
  },
  docChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginTop: 10,
    alignSelf: "flex-start",
    borderRadius: BorderRadius.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  docText: { fontSize: 13, fontWeight: "500" },
  tagRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 8 },
  tag: { fontSize: 14, fontWeight: "600", color: theme.brand },
  gallery: { marginTop: 10, marginRight: -Spacing.three },
  galleryContent: { gap: 8, paddingRight: Spacing.three },
  galleryItem: {
    width: 200,
    height: 250,
    aspectRatio: undefined,
    borderRadius: MEDIA_RADIUS,
  },
  actions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginTop: 8,
  },
  pollActions: { marginLeft: 0 },
  action: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    minWidth: 44,
    minHeight: 32,
    borderRadius: BorderRadius.full,
    flexShrink: 0,
  },
  saveAction: { marginLeft: "auto", minWidth: 0 },
  // Lines the last icon up with the right edge of the text.
  shareAction: { minWidth: 32, justifyContent: "flex-end" },
  pollAction: { paddingHorizontal: 8 },
  actionPressed: { opacity: 0.55 },
  count: { fontSize: 13, lineHeight: 18 },
  menuBackdrop: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 },
  menu: {
    position: "absolute",
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: BorderRadius.md,
    paddingVertical: 4,
    minWidth: 190,
    shadowColor: StaticColors.black,
    shadowOpacity: 0.12,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 8,
  },
  menuItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: Spacing.three,
    paddingVertical: 10,
  },
  menuText: { fontSize: 15, fontWeight: "500" },
  confirmText: {
    fontSize: 14,
    fontWeight: "600",
    paddingHorizontal: Spacing.three,
    paddingVertical: 6,
  },
  confirmRow: {
    flexDirection: "row",
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingBottom: 6,
  },
  confirmBtn: {
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: BorderRadius.sm,
  },
  deleteBtn: { backgroundColor: theme.danger },
  deleteBtnText: { color: theme.textOnBrand, fontWeight: "600" },
});
