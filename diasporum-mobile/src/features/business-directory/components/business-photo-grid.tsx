/**
 * BusinessPhotoGrid — three-column grid of a business's photos (cover +
 * gallery, logo excluded). Tapping a tile opens the shared PhotoViewerModal
 * at that position.
 */
import React, { useMemo, useState } from "react";
import { Pressable, StyleSheet, useWindowDimensions, View } from "react-native";

import { useSession } from "@/core/session/session-provider";
import { PhotoViewerModal } from "@/shared/components/photo-viewer-modal";
import { createDirectoryApi } from "../services/directory-api";
import type { BusinessMedia } from "../types/directory-types";
import { BusinessImage } from "./business-image";

const GAP = 8;

export function BusinessPhotoGrid({
  businessId,
  name,
  coverMediaId,
  media,
  columns = 3,
}: {
  businessId: string;
  name: string;
  coverMediaId: string | null;
  media: BusinessMedia[];
  columns?: number;
}) {
  const { apiClient } = useSession();
  const api = useMemo(() => createDirectoryApi(apiClient), [apiClient]);
  const { width } = useWindowDimensions();
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);

  const photos = useMemo(() => {
    const gallery = media
      .filter((item) => item.role === "GALLERY")
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((item) => item.mediaId);
    return coverMediaId
      ? [coverMediaId, ...gallery.filter((id) => id !== coverMediaId)]
      : gallery;
  }, [coverMediaId, media]);

  // Grid width approximates the screen minus both side gutters.
  const tile = Math.floor((width - 32 - GAP * (columns - 1)) / columns);

  return (
    <View style={styles.grid}>
      {photos.map((mediaId, index) => (
        <Pressable
          key={mediaId}
          accessibilityRole="imagebutton"
          accessibilityLabel={`${name} photo ${index + 1} of ${photos.length}`}
          onPress={() => setViewerIndex(index)}
          style={({ pressed }) => [
            styles.tile,
            { width: tile, height: tile },
            pressed && styles.pressed,
          ]}
        >
          <BusinessImage
            businessId={businessId}
            mediaId={mediaId}
            label={`${name} photo ${index + 1}`}
            iconSize={22}
            style={styles.image}
          />
        </Pressable>
      ))}
      <PhotoViewerModal
        visible={viewerIndex !== null}
        mediaIds={photos}
        resolve={(id) => api.mediaUrl(businessId, id).then((r) => r.downloadUrl)}
        refresh={(id) => api.mediaUrl(businessId, id).then((r) => r.downloadUrl)}
        initialIndex={viewerIndex ?? 0}
        onClose={() => setViewerIndex(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: "row", flexWrap: "wrap", gap: GAP },
  tile: { borderRadius: 10, overflow: "hidden" },
  image: { width: "100%", height: "100%" },
  pressed: { opacity: 0.8 },
});
