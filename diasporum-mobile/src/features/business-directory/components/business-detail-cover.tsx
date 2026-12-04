/**
 * BusinessDetailCover — edge-to-edge cover image with floating circular
 * controls (back / save / share / more) and a gallery counter that opens the
 * shared PhotoViewerModal. The white content panel overlaps the image bottom
 * via negative margin on the screen side, matching the detail design.
 */
import React, { useMemo, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { useSession } from "@/core/session/session-provider";
import { useTheme } from "@/hooks/use-theme";
import { PhotoViewerModal } from "@/shared/components/photo-viewer-modal";
import { createDirectoryApi } from "../services/directory-api";
import type { BusinessMedia } from "../types/directory-types";
import { BusinessImage } from "./business-image";
import { StaticColors, blackAlpha } from '@/constants/theme';

export const COVER_HEIGHT = 280;

function FloatButton({
  icon,
  label,
  onPress,
  color = StaticColors.black,
  disabled,
}: {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  label: string;
  onPress: () => void;
  color?: string;
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      hitSlop={6}
      style={({ pressed }) => [styles.float, pressed && styles.floatPressed]}
    >
      {disabled ? (
        <ActivityIndicator size={17} color={color} />
      ) : (
        <Ionicons name={icon} size={20} color={color} />
      )}
    </Pressable>
  );
}

export function BusinessDetailCover({
  businessId,
  name,
  coverMediaId,
  media,
  saved,
  saveBusy,
  onToggleSave,
  onShare,
  onMore,
}: {
  businessId: string;
  name: string;
  coverMediaId: string | null;
  media: BusinessMedia[];
  saved: boolean;
  saveBusy: boolean;
  onToggleSave: () => void;
  onShare: () => void;
  onMore: () => void;
}) {
  const theme = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { apiClient } = useSession();
  const api = useMemo(() => createDirectoryApi(apiClient), [apiClient]);
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);

  // Cover first, then gallery order — the logo stays out of the slideshow.
  const slides = useMemo(() => {
    const gallery = media
      .filter((item) => item.role === "GALLERY")
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((item) => item.mediaId);
    return coverMediaId ? [coverMediaId, ...gallery.filter((id) => id !== coverMediaId)] : gallery;
  }, [coverMediaId, media]);

  const hero = coverMediaId ?? slides[0] ?? null;

  return (
    <View style={[styles.root, { backgroundColor: theme.backgroundElement }]}>
      <Pressable
        accessibilityRole="imagebutton"
        accessibilityLabel={slides.length ? `View ${slides.length} business photos` : `${name} cover`}
        onPress={() => slides.length > 0 && setViewerIndex(0)}
        disabled={slides.length === 0}
        style={styles.hero}
      >
        <BusinessImage
          businessId={businessId}
          mediaId={hero}
          label={`${name} cover`}
          iconSize={52}
          style={styles.image}
        />
      </Pressable>

      <View style={[styles.topRow, { paddingTop: insets.top + 10 }]} pointerEvents="box-none">
        <FloatButton icon="chevron-back" label="Go back" onPress={() => router.back()} />
        <View style={styles.topActions}>
          <FloatButton
            icon={saved ? "heart" : "heart-outline"}
            label={saved ? `Unsave ${name}` : `Save ${name}`}
            color={saved ? theme.error : theme.text}
            disabled={saveBusy}
            onPress={onToggleSave}
          />
          <FloatButton icon="share-social-outline" label={`Share ${name}`} onPress={onShare} />
          <FloatButton icon="ellipsis-horizontal" label="More actions" onPress={onMore} />
        </View>
      </View>

      {slides.length > 1 ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Open gallery, ${slides.length} photos`}
          onPress={() => setViewerIndex(0)}
          style={({ pressed }) => [styles.counter, pressed && styles.floatPressed]}
        >
          <Ionicons name="images-outline" size={14} color={StaticColors.white} />
          <ThemedText style={styles.counterText}>{`1/${slides.length}`}</ThemedText>
        </Pressable>
      ) : null}

      <PhotoViewerModal
        visible={viewerIndex !== null}
        mediaIds={slides}
        resolve={(mediaId) => api.mediaUrl(businessId, mediaId).then((r) => r.downloadUrl)}
        refresh={(mediaId) => api.mediaUrl(businessId, mediaId).then((r) => r.downloadUrl)}
        initialIndex={viewerIndex ?? 0}
        onClose={() => setViewerIndex(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { width: "100%", height: COVER_HEIGHT },
  hero: { flex: 1 },
  image: { width: "100%", height: "100%" },
  topRow: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    flexDirection: "row",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingTop: 12,
  },
  topActions: { flexDirection: "row", gap: 10 },
  float: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: StaticColors.white,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: StaticColors.black,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.18,
    shadowRadius: 4,
    elevation: 3,
  },
  floatPressed: { opacity: 0.8 },
  counter: {
    position: "absolute",
    right: 16,
    bottom: 30,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: blackAlpha(0.55),
    borderRadius: 14,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  counterText: { color: StaticColors.white, fontSize: 12, fontWeight: "700" },
});
