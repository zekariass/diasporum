/**
 * BusinessDetailCover — the cover image as a rounded card inset from the
 * screen edges, with round controls floating on it (back; share, save and
 * more) and a gallery counter that opens the shared PhotoViewerModal.
 */
import React, { useMemo, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { useSession } from "@/core/session/session-provider";
import { useTheme } from "@/hooks/use-theme";
import { RoundIconButton } from "@/shared/components/concept-kit";
import { PhotoViewerModal } from "@/shared/components/photo-viewer-modal";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import { createDirectoryApi } from "../services/directory-api";
import type { BusinessMedia } from "../types/directory-types";
import { BusinessImage } from "./business-image";

const COVER_HEIGHT = 190;

export function BusinessDetailCover({
  businessId,
  name,
  coverMediaId,
  media,
  saved,
  saveBusy = false,
  onToggleSave,
  onShare,
  onMore,
}: {
  businessId: string;
  name: string;
  coverMediaId: string | null;
  media: BusinessMedia[];
  saved: boolean;
  saveBusy?: boolean;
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

  const goBack = () => {
    // A shared link can open the profile with no history behind it.
    if (typeof router.canGoBack === "function" && !router.canGoBack()) {
      router.replace("/(app)/businesses" as never);
    } else {
      router.back();
    }
  };

  return (
    <View style={[styles.root, { paddingTop: insets.top + Spacing.two }]}>
      <View style={[styles.card, { backgroundColor: theme.selected }]}>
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

        <View style={styles.topRow} pointerEvents="box-none">
          <RoundIconButton icon="chevron-back" label="Go back" variant="overlay" onPress={goBack} />
          <View style={styles.actions}>
            <RoundIconButton icon="share-outline" label="Share" variant="overlay" onPress={onShare} />
            <RoundIconButton
              icon={saved ? "bookmark" : "bookmark-outline"}
              label={saved ? `Unsave ${name}` : `Save ${name}`}
              variant="overlay"
              disabled={saveBusy}
              onPress={onToggleSave}
            />
            <RoundIconButton icon="ellipsis-horizontal" label="More actions" variant="overlay" onPress={onMore} />
          </View>
        </View>

        {slides.length > 1 ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Open gallery, ${slides.length} photos`}
            onPress={() => setViewerIndex(0)}
            style={({ pressed }) => [
              styles.counter,
              { backgroundColor: theme.mediaScrim },
              pressed && styles.pressed,
            ]}
          >
            <Ionicons name="images-outline" size={14} color={theme.staticWhite} />
            <ThemedText style={[TextStyles.badge, { color: theme.staticWhite }]}>
              {`1/${slides.length}`}
            </ThemedText>
          </Pressable>
        ) : null}
      </View>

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
  root: { paddingHorizontal: Spacing.three },
  card: { height: COVER_HEIGHT, borderRadius: BorderRadius.xl, overflow: "hidden" },
  hero: { flex: 1 },
  image: { width: "100%", height: "100%" },
  topRow: {
    position: "absolute",
    top: Spacing.three,
    left: Spacing.three,
    right: Spacing.three,
    flexDirection: "row",
    justifyContent: "space-between",
  },
  actions: { flexDirection: "row", gap: Spacing.two },
  pressed: { opacity: 0.8 },
  counter: {
    position: "absolute",
    right: Spacing.three,
    bottom: Spacing.three,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    borderRadius: BorderRadius.full,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
});
