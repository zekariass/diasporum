import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Image } from "expo-image";
import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { ApiError } from "@/core/api/api-error";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import type {
  MatchmakingPhotoList,
  MatchmakingProfilePhoto,
} from "../types/matchmaking-types";
import { useMatchmakingApi } from "../hooks/use-matchmaking-api";
import {
  pickAndUploadMatchmakingPhotos,
  pickAndUploadMatchmakingVideo,
} from "../services/matchmaking-media-api";
import { matchmakingError } from "../services/matchmaking-errors";
import { useSession } from "@/core/session/session-provider";
import { VideoThumbnail } from "./video-thumbnail";
import { StaticColors, blackAlpha } from "@/constants/theme";
import { appAlert } from "@/shared/components/alert-host";

const COLUMNS = 2;

type Cell =
  | { type: "media"; item: MatchmakingProfilePhoto; index: number }
  | { type: "add"; kind: "PHOTO" | "VIDEO" }
  | { type: "space"; key: number };

/**
 * Shared gallery manager used by setup and profile editing: photos and short
 * videos up to the server's limits, with reorder, remove and choosing the main
 * photo. Every change goes through the /profile/photos API and the returned
 * list replaces local state, so the server stays the single source of truth.
 */
export function MatchmakingPhotoManager({
  gallery,
  onChange,
  disabled = false,
}: {
  gallery: MatchmakingPhotoList;
  onChange: (list: MatchmakingPhotoList) => void;
  disabled?: boolean;
}) {
  const theme = useTheme();
  const api = useMatchmakingApi();
  const { apiClient } = useSession();
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState<"PHOTO" | "VIDEO" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { photos: items, maxPhotos, maxVideos, maxVideoDurationMs } = gallery;
  const photoCount = items.filter((item) => item.kind === "PHOTO").length;
  const videoCount = items.length - photoCount;
  const locked = disabled || busy;

  // The profile response carries the items but not the video limits.
  const report = useRef(onChange);
  useEffect(() => {
    report.current = onChange;
  }, [onChange]);
  useEffect(() => {
    let live = true;
    api
      .photos()
      .then((list) => {
        if (live) report.current(list);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [api]);

  const run = async (operation: () => Promise<MatchmakingPhotoList | null>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const list = await operation();
      if (list) onChange(list);
    } catch (cause) {
      setError(
        matchmakingError(
          cause,
          // Picking and reading a file fails with its own explanation.
          cause instanceof Error && !ApiError.isApiError(cause)
            ? cause.message
            : "Your photos could not be updated.",
        ),
      );
    } finally {
      setBusy(false);
    }
  };

  const add = (kind: "PHOTO" | "VIDEO") => {
    setUploading(kind);
    void run(async () => {
      const video =
        kind === "VIDEO"
          ? await pickAndUploadMatchmakingVideo(apiClient, maxVideoDurationMs)
          : null;
      const uploaded =
        kind === "VIDEO"
          ? video
            ? [video]
            : []
          : await pickAndUploadMatchmakingPhotos(
              apiClient,
              Math.max(0, maxPhotos - photoCount),
            );
      let list: MatchmakingPhotoList | null = null;
      for (const item of uploaded) list = await api.addPhoto(item.assetId);
      return list;
    }).finally(() => setUploading(null));
  };

  const remove = (item: MatchmakingProfilePhoto) => {
    const noun = item.kind === "VIDEO" ? "video" : "photo";
    const lastPhoto = item.kind === "PHOTO" && photoCount === 1;
    appAlert(
      item.isPrimary ? "Remove your main photo?" : `Remove ${noun}?`,
      lastPhoto
        ? "Without a photo, everyone sees your avatar, including matches you swapped photos with."
        : item.isPrimary
          ? "The next photo becomes your main photo."
          : `This ${noun} will be removed from your dating profile.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Remove",
          style: "destructive",
          onPress: () => void run(() => api.deletePhoto(item.id)),
        },
      ],
    );
  };

  const move = (index: number, delta: -1 | 1) => {
    const swap = index + delta;
    if (swap < 0 || swap >= items.length) return;
    const ids = items.map((item) => item.id);
    [ids[index], ids[swap]] = [ids[swap], ids[index]];
    void run(() => api.reorderPhotos(ids));
  };

  const cells: Cell[] = items.map((item, index) => ({
    type: "media",
    item,
    index,
  }));
  if (photoCount < maxPhotos) cells.push({ type: "add", kind: "PHOTO" });
  if (videoCount < maxVideos) cells.push({ type: "add", kind: "VIDEO" });
  for (let key = 0; cells.length % COLUMNS !== 0; key++)
    cells.push({ type: "space", key });
  const rows: Cell[][] = [];
  for (let i = 0; i < cells.length; i += COLUMNS)
    rows.push(cells.slice(i, i + COLUMNS));

  const mediaCell = (item: MatchmakingProfilePhoto, index: number) => {
    const noun = item.kind === "VIDEO" ? "video" : "photo";
    return (
      <View
        key={item.id}
        style={[
          styles.cell,
          {
            borderColor: theme.borderSubtle,
            backgroundColor: theme.surfaceRaised,
          },
        ]}
      >
        {!item.url ? (
          <View style={[StyleSheet.absoluteFill, styles.thumbPending]}>
            <Ionicons name="hourglass" size={22} color={theme.textSecondary} />
          </View>
        ) : item.kind === "VIDEO" ? (
          <VideoThumbnail
            uri={item.url}
            label={`Profile video ${index + 1}`}
            playSize={34}
          />
        ) : (
          <Image
            source={{ uri: item.url }}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            // The tile is wide: keep the top, where faces are.
            contentPosition="top"
            accessibilityLabel={`Profile photo ${index + 1}`}
          />
        )}
        {item.isPrimary ? (
          <View style={[styles.primaryBadge, { backgroundColor: theme.brand }]}>
            <ThemedText
              style={[TextStyles.badge, { color: theme.textOnBrand }]}
            >
              Main
            </ThemedText>
          </View>
        ) : null}
        <View style={styles.cellActions}>
          {item.kind === "PHOTO" ? (
            <IconAction
              icon={item.isPrimary ? "star" : "star-outline"}
              label={item.isPrimary ? "Main photo" : "Make main photo"}
              disabled={locked || item.isPrimary}
              color={StaticColors.white}
              onPress={() => void run(() => api.setPrimaryPhoto(item.id))}
            />
          ) : null}
          <IconAction
            icon="chevron-back"
            label={`Move ${noun} earlier`}
            disabled={locked || index === 0}
            color={StaticColors.white}
            onPress={() => move(index, -1)}
          />
          <IconAction
            icon="chevron-forward"
            label={`Move ${noun} later`}
            disabled={locked || index === items.length - 1}
            color={StaticColors.white}
            onPress={() => move(index, 1)}
          />
          <IconAction
            icon="trash-outline"
            label={`Remove ${noun}`}
            disabled={locked}
            color={StaticColors.white}
            onPress={() => remove(item)}
          />
        </View>
      </View>
    );
  };

  const addCell = (kind: "PHOTO" | "VIDEO") => {
    const noun = kind === "VIDEO" ? "video" : "photo";
    const active = uploading === kind;
    return (
      <Pressable
        key={`add-${kind}`}
        accessibilityRole="button"
        accessibilityLabel={active ? `Uploading ${noun}` : `Add ${noun}`}
        disabled={locked}
        onPress={() => add(kind)}
        style={[
          styles.cell,
          styles.addCell,
          { borderColor: theme.borderStrong },
          locked && !active && styles.actionDisabled,
        ]}
      >
        {active ? (
          <ActivityIndicator size="small" color={theme.brand} />
        ) : (
          <Ionicons
            name={kind === "VIDEO" ? "videocam-outline" : "camera-outline"}
            size={26}
            color={theme.textSecondary}
          />
        )}
        <ThemedText style={TextStyles.labelSmall} themeColor="textSecondary">
          {active ? "Uploading…" : `Add ${noun}`}
        </ThemedText>
      </Pressable>
    );
  };

  return (
    <View style={styles.root}>
      <View style={styles.grid}>
        {rows.map((row, rowIndex) => (
          <View key={rowIndex} style={styles.row}>
            {row.map((cell) =>
              cell.type === "media" ? (
                mediaCell(cell.item, cell.index)
              ) : cell.type === "add" ? (
                addCell(cell.kind)
              ) : (
                <View key={`space-${cell.key}`} style={styles.space} />
              ),
            )}
          </View>
        ))}
      </View>
      <ThemedText style={TextStyles.caption} themeColor="textSecondary">
        {`${photoCount} of ${maxPhotos} photos`}
        {maxVideos > 0
          ? ` · ${videoCount} of ${maxVideos} videos, up to ${Math.round(maxVideoDurationMs / 1000)} seconds each`
          : ""}
      </ThemedText>
      {error ? (
        <ThemedText
          themeColor="error"
          style={styles.error}
          accessibilityRole="alert"
        >
          {error}
        </ThemedText>
      ) : null}
    </View>
  );
}

function IconAction({
  icon,
  label,
  disabled,
  color,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  disabled?: boolean;
  color: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      hitSlop={6}
      accessibilityState={{ disabled }}
      style={({ pressed }) => [
        styles.action,
        disabled && styles.actionDisabled,
        pressed && styles.actionPressed,
      ]}
    >
      <Ionicons name={icon} size={16} color={color} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { gap: Spacing.two },
  grid: { gap: 10 },
  row: { flexDirection: "row", gap: 10 },
  cell: {
    flex: 1,
    aspectRatio: 172 / 128,
    borderWidth: 1,
    borderRadius: 20,
    overflow: "hidden",
  },
  addCell: {
    borderStyle: "dashed",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
  },
  space: { flex: 1 },
  thumbPending: { alignItems: "center", justifyContent: "center" },
  primaryBadge: {
    position: "absolute",
    top: 10,
    left: 10,
    borderRadius: BorderRadius.full,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  cellActions: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: "row",
    justifyContent: "space-around",
    paddingVertical: 5,
    backgroundColor: blackAlpha(0.45),
  },
  action: { padding: 4 },
  actionPressed: { opacity: 0.5 },
  actionDisabled: { opacity: 0.4 },
  error: { fontSize: 13 },
});
