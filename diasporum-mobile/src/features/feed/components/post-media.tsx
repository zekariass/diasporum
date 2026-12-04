/**
 * PostMedia — the media attachment slot of a post row / post detail.
 * Spec: docs/design/social/SOCIAL_COMPONENT_GUIDELINES.md §6 and
 * SOCIAL_DESIGN_TOKENS.md §3.3.
 *
 *  - One image: frame clamped between 4:5 portrait and 1.91:1 landscape,
 *    max height min(width × 1.25, 520), 12 pt radius, hairline border.
 *  - Several images: 240 pt-high carousel, each tile at its own (clamped)
 *    ratio, 4 pt gap, bleeding to the right screen edge; "1/4" pill on the
 *    first tile when there are more than two.
 *  - Video: same clamp, native controls; black letterbox while loading.
 *  - Audio: AudioAttachment row. Document: neutral chip with type + size.
 *
 * Tapping an image opens the full-screen viewer (not post detail).
 */
import React, { useCallback, useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useVideoPlayer, VideoView } from "expo-video";

import { ThemedText } from "@/components/themed-text";
import { useSession } from "@/core/session/session-provider";
import { useTheme } from "@/hooks/use-theme";
import { PhotoViewerModal } from "@/shared/components/photo-viewer-modal";
import { useThemedStyles } from '@/hooks/use-themed-styles';
import { type ThemeTokens, StaticColors } from '@/constants/theme';
import { BorderRadius } from "@/shared/theme/spacing";
import { SocialLayout, TextStyles } from "@/shared/theme/text-styles";
import { compactCount } from "@/shared/utils/intl";
import type { MediaAttachment } from "../types/feed-types";
import {
  getFeedMediaUrl,
  peekFeedMediaUrl,
  refreshFeedMediaUrl,
} from "../utils/media-cache";
import { AudioAttachment } from "./audio-attachment";
import { MediaImage } from "./media-image";

const R = SocialLayout.mediaRadius;

/** Measured image ratios, shared across mounts (feed → detail) so frames keep
 * their real shape instead of resizing after the bitmap lands. */
const mediaRatios = new Map<string, number>();
function rememberRatio(id: string, ratio: number) {
  if (mediaRatios.size >= 500 && !mediaRatios.has(id)) {
    const oldest = mediaRatios.keys().next().value;
    if (oldest !== undefined) mediaRatios.delete(oldest);
  }
  mediaRatios.set(id, ratio);
}

export function clampMediaRatio(width: number, height: number): number {
  if (!(width > 0) || !(height > 0)) return SocialLayout.mediaMinRatio;
  return Math.min(
    SocialLayout.mediaMaxRatio,
    Math.max(SocialLayout.mediaMinRatio, width / height),
  );
}

function fmtSize(bytes?: number | null): string {
  if (!bytes) return "";
  return bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function docKind(mime?: string | null): string {
  if (!mime) return "Document";
  if (mime.includes("pdf")) return "PDF document";
  if (mime.includes("word") || mime.includes("msword")) return "Word document";
  if (mime.includes("sheet") || mime.includes("excel")) return "Spreadsheet";
  if (mime.includes("presentation") || mime.includes("powerpoint"))
    return "Presentation";
  if (mime.startsWith("text/")) return "Text file";
  return "Document";
}

function SingleImage({
  media,
  onPress,
  label,
}: {
  media: MediaAttachment;
  onPress: () => void;
  label: string;
}) {
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  const [ratio, setRatio] = useState(
    () => mediaRatios.get(media.id) ?? SocialLayout.mediaMinRatio,
  );
  const [width, setWidth] = useState(0);
  const onDimensions = useCallback(
    (w: number, h: number) => {
      const r = clampMediaRatio(w, h);
      rememberRatio(media.id, r);
      setRatio(r);
    },
    [media.id],
  );
  const maxHeight = width
    ? Math.min(width * 1.25, SocialLayout.mediaMaxHeight)
    : SocialLayout.mediaMaxHeight;
  return (
    <Pressable
      onPress={onPress}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      accessibilityRole="imagebutton"
      accessibilityLabel={label}
      style={[
        styles.frame,
        { borderColor: theme.divider, backgroundColor: theme.mediaPlaceholder },
      ]}
    >
      <MediaImage
        mediaId={media.id}
        feed
        onDimensions={onDimensions}
        accessibilityLabel={label}
        style={{
          width: "100%",
          aspectRatio: ratio,
          maxHeight,
          borderRadius: 0,
        }}
      />
    </Pressable>
  );
}

function CarouselTile({
  media,
  index,
  total,
  onPress,
  label,
}: {
  media: MediaAttachment;
  index: number;
  total: number;
  onPress: () => void;
  label: string;
}) {
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  const [ratio, setRatio] = useState(
    () => mediaRatios.get(media.id) ?? SocialLayout.mediaMinRatio,
  );
  const onDimensions = useCallback(
    (w: number, h: number) => {
      const r = clampMediaRatio(w, h);
      rememberRatio(media.id, r);
      setRatio(r);
    },
    [media.id],
  );
  const h = SocialLayout.carouselHeight;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="imagebutton"
      accessibilityLabel={label}
      style={[
        styles.frame,
        {
          width: Math.round(h * ratio),
          height: h,
          borderColor: theme.divider,
          backgroundColor: theme.mediaPlaceholder,
        },
      ]}
    >
      <MediaImage
        mediaId={media.id}
        feed
        onDimensions={onDimensions}
        accessibilityLabel={label}
        style={{ width: "100%", height: "100%", aspectRatio: undefined, borderRadius: 0 }}
      />
      {index === 0 && total > 2 ? (
        <View style={[styles.counter, { backgroundColor: theme.scrim }]}>
          <ThemedText
            style={[TextStyles.caption, styles.counterText]}
            maxFontSizeMultiplier={1.2}
          >
            {`1/${total}`}
          </ThemedText>
        </View>
      ) : null}
    </Pressable>
  );
}

/** Video attachment — feed-authorized source, native controls. */
function VideoAttachment({ mediaId }: { mediaId: string }) {
  const styles = useThemedStyles(createStyles);
  const { apiClient } = useSession();
  const [uri, setUri] = useState<string | null>(() => peekFeedMediaUrl(mediaId));
  useEffect(() => {
    let cancelled = false;
    getFeedMediaUrl(apiClient, mediaId)
      .then((u) => !cancelled && setUri(u))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [apiClient, mediaId]);
  const player = useVideoPlayer(uri);
  return (
    <VideoView
      player={player}
      style={styles.video}
      contentFit="contain"
      nativeControls
      accessibilityLabel="Video"
    />
  );
}

function DocumentChip({ attachment }: { attachment: MediaAttachment }) {
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  const kind = docKind(attachment.mimeType);
  const size = fmtSize(attachment.sizeBytes);
  return (
    <View
      style={[styles.docChip, { backgroundColor: theme.backgroundElement }]}
      accessibilityLabel={size ? `${kind}, ${size}` : kind}
    >
      <Ionicons name="document-text-outline" size={20} color={theme.textSecondary} />
      <ThemedText style={TextStyles.secondary} numberOfLines={1}>
        {kind}
      </ThemedText>
      {size ? (
        <ThemedText style={TextStyles.caption} themeColor="textSecondary">
          {size}
        </ThemedText>
      ) : null}
    </View>
  );
}

export function PostMedia({
  media,
  onImagePress,
  authorName,
  bleed = true,
}: {
  media: MediaAttachment[];
  /** When set, image taps call this instead of opening the photo viewer. */
  onImagePress?: (index: number) => void;
  /** For screen-reader labels ("Photo 1 of 3 by Selam"). */
  authorName?: string;
  /** Multi-image carousel bleeds to the right screen edge (feed rows). */
  bleed?: boolean;
}) {
  const styles = useThemedStyles(createStyles);
  const { apiClient } = useSession();
  const images = media.filter((m) => m.purpose === "FEED_IMAGE");
  const others = media.filter((m) => m.purpose !== "FEED_IMAGE");
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);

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
  const label = (i: number) =>
    `Photo ${i + 1} of ${images.length}${authorName ? ` by ${authorName}` : ""}`;

  return (
    <View style={styles.wrap}>
      {images.length === 1 ? (
        <SingleImage media={images[0]} onPress={() => pressImage(0)} label={label(0)} />
      ) : null}
      {images.length > 1 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={bleed ? styles.galleryBleed : undefined}
          contentContainerStyle={[styles.galleryContent, bleed && styles.galleryContentBleed]}
          accessibilityLabel={`${compactCount(images.length)} photos`}
        >
          {images.map((m, i) => (
            <CarouselTile
              key={m.id}
              media={m}
              index={i}
              total={images.length}
              onPress={() => pressImage(i)}
              label={label(i)}
            />
          ))}
        </ScrollView>
      ) : null}
      {images.length > 0 ? (
        <PhotoViewerModal
          visible={viewerIndex !== null}
          mediaIds={images.map((m) => m.id)}
          resolve={resolveViewer}
          refresh={refreshViewer}
          initialIndex={viewerIndex ?? 0}
          onClose={() => setViewerIndex(null)}
        />
      ) : null}
      {others.map((m) =>
        m.purpose === "FEED_AUDIO" ? (
          <AudioAttachment key={m.id} mediaId={m.id} durationMs={m.durationMs} />
        ) : m.purpose === "FEED_VIDEO" ? (
          <VideoAttachment key={m.id} mediaId={m.id} />
        ) : (
          <DocumentChip key={m.id} attachment={m} />
        ),
      )}
    </View>
  );
}

const createStyles = (theme: ThemeTokens) => StyleSheet.create({
  wrap: { gap: SocialLayout.blockGap },
  frame: {
    borderRadius: R,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  galleryBleed: { marginRight: -SocialLayout.gutter },
  galleryContent: { gap: 4 },
  galleryContentBleed: { paddingRight: SocialLayout.gutter },
  counter: {
    position: "absolute",
    top: 8,
    right: 8,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: BorderRadius.full,
  },
  // White on the scrim pill is a physically-anchored media overlay.
  counterText: { color: theme.staticWhite },
  video: {
    width: "100%",
    aspectRatio: 16 / 9,
    borderRadius: R,
    backgroundColor: StaticColors.black,
  },
  docChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    alignSelf: "flex-start",
    maxWidth: "100%",
    minHeight: 44,
    borderRadius: R,
    paddingHorizontal: 12,
  },
});
