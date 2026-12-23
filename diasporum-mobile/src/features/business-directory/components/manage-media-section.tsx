/**
 * ManageMediaSection — media management used by the Manage Business Media tab.
 * Logo/cover slots plus gallery rows (remove, set-as-cover, reorder, replace,
 * add photo) — preserves the original Manage Business behaviour, including
 * the banner-crop flow and the shared media upload pipeline.
 */

import * as ImagePicker from "expo-image-picker";
import { Ionicons } from "@expo/vector-icons";
import { useMemo, useState } from "react";
import {
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import type { ApiClient } from "@/core/api/api-client";
import { BannerCropModal, type CropSource } from "./banner-crop-modal";
import type { Feedback } from "./directory-ui";
import { BusinessImage } from "./business-image";
import { createDirectoryApi, uploadBusinessImage } from "../services/directory-api";
import type {
  BusinessDetail,
  BusinessMedia,
  SelectedImage,
} from "../types/directory-types";
import { directoryErrorMessage } from "../utils/directory-errors";
import {
  DirectoryButton,
  DirectoryChip,
  FeedbackBanner,
  SectionTitle,
} from "./directory-ui";
import { useTheme } from "@/hooks/use-theme";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { StaticColors, Fonts } from '@/constants/theme';
import { appAlert } from "@/shared/components/alert-host";

export interface ManageMediaSectionProps {
  businessId: string;
  detail: BusinessDetail | null;
  client: ApiClient;
  /** Reload detail after a mutation. */
  onChanged: () => void;
}

export function ManageMediaSection({
  businessId,
  detail,
  client,
  onChanged,
}: ManageMediaSectionProps) {
  const api = useMemo(() => createDirectoryApi(client), [client]);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [cropSource, setCropSource] = useState<CropSource | null>(null);

  const media = detail?.media ?? [];
  const gallery = media.filter((item) => item.role === "GALLERY");

  const pickImage = async (
    role: BusinessMedia["role"],
  ): Promise<(SelectedImage & { width?: number; height?: number }) | null> => {
    const permission =
      await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      setFeedback({
        tone: "error",
        message: "Allow photo library access to upload images.",
      });
      return null;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      quality: 0.8,
    });
    if (result.canceled || !result.assets[0]) return null;
    const asset = result.assets[0];
    return {
      uri: asset.uri,
      mimeType: asset.mimeType ?? "image/jpeg",
      size: asset.fileSize ?? undefined,
      width: asset.width,
      height: asset.height,
    };
  };

  const upload = async (role: BusinessMedia["role"]) => {
    const image = await pickImage(role);
    if (!image) return;
    if (role === "COVER") {
      setCropSource({
        uri: image.uri,
        width: image.width ?? 0,
        height: image.height ?? 0,
        mimeType: image.mimeType,
      });
      return;
    }
    setBusy(true);
    try {
      await uploadBusinessImage(
        client,
        businessId,
        image,
        role,
        nextSortOrder(),
      );
      setFeedback({ tone: "success", message: "Photo uploaded." });
      onChanged();
    } catch (error) {
      setFeedback({ tone: "error", message: directoryErrorMessage(error, "That change didn't save. Try again.") });
    } finally {
      setBusy(false);
    }
  };

  const nextSortOrder = () =>
    gallery.reduce((max, item) => Math.max(max, item.sortOrder), 0) + 1;

  const changeRole = async (
    item: BusinessMedia,
    role: BusinessMedia["role"],
    sortOrder?: number,
  ) => {
    setBusy(true);
    try {
      await api.updateMedia(businessId, item.mediaId, role, sortOrder);
      setFeedback({
        tone: "success",
        message: role === "COVER" ? "Set as your banner." : "Photo updated.",
      });
      onChanged();
    } catch (error) {
      setFeedback({ tone: "error", message: directoryErrorMessage(error, "That change didn't save. Try again.") });
    } finally {
      setBusy(false);
    }
  };

  const reorder = async (item: BusinessMedia, direction: -1 | 1) => {
    const siblings = [...gallery].sort((a, b) => a.sortOrder - b.sortOrder);
    const index = siblings.findIndex((g) => g.mediaId === item.mediaId);
    const swap = siblings[index + direction];
    if (!swap) return;
    await changeRole(item, "GALLERY", swap.sortOrder);
    await changeRole(swap, "GALLERY", item.sortOrder);
  };

  const remove = async (item: BusinessMedia) => {
    setBusy(true);
    try {
      await api.detachMedia(businessId, item.mediaId);
      setFeedback({ tone: "success", message: "Photo removed." });
      onChanged();
    } catch (error) {
      setFeedback({ tone: "error", message: directoryErrorMessage(error, "That change didn't save. Try again.") });
    } finally {
      setBusy(false);
    }
  };

  const cropUpload = async (cropped: SelectedImage) => {
    setCropSource(null);
    setBusy(true);
    try {
      await uploadBusinessImage(
        client,
        businessId,
        cropped,
        "COVER",
        0,
      );
      setFeedback({ tone: "success", message: "Cover updated." });
      onChanged();
    } catch (error) {
      setFeedback({ tone: "error", message: directoryErrorMessage(error, "That change didn't save. Try again.") });
    } finally {
      setBusy(false);
    }
  };

  const removeGalleryPhoto = (item: BusinessMedia) => {
    appAlert("Remove photo", "Remove this photo from the gallery?", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Remove",
        style: "destructive",
        onPress: () => void remove(item),
      },
    ]);
  };

  return (
    <View style={styles.section}>
      {feedback ? (
        <FeedbackBanner
          feedback={feedback}
          onDismiss={() => setFeedback(null)}
        />
      ) : null}
      <SectionTitle title="Business logo" />
      <MediaSlot
        businessId={businessId}
        mediaId={detail?.business.logoMediaId}
        onPress={() => upload("LOGO")}
        busy={busy}
      />
      <SectionTitle title="Cover image" />
      <MediaSlot
        businessId={businessId}
        mediaId={detail?.business.coverMediaId}
        cover
        onPress={() => upload("COVER")}
        busy={busy}
      />
      <SectionTitle title="Gallery photos" />
      {gallery.map((item, index) => (
        <GalleryPhotoRow
          key={item.mediaId}
          businessId={businessId}
          item={item}
          index={index}
          count={gallery.length}
          busy={busy}
          onRemove={() => removeGalleryPhoto(item)}
          onSetCover={() => changeRole(item, "COVER")}
          onMoveUp={() => reorder(item, -1)}
          onMoveDown={() => reorder(item, 1)}
          onReplace={() => replaceGallery(item)}
        />
      ))}
      <DirectoryButton
        label={busy ? "Working…" : "Add photo"}
        icon="add"
        onPress={() => upload("GALLERY")}
        disabled={busy}
      />
      <BannerCropModal
        source={cropSource}
        onCancel={() => setCropSource(null)}
        onConfirm={cropUpload}
      />
    </View>
  );

  function replaceGallery(item: BusinessMedia) {
    void (async () => {
      const image = await pickImage("GALLERY");
      if (!image) return;
      setBusy(true);
      try {
        await api.detachMedia(businessId, item.mediaId);
        await uploadBusinessImage(
          client,
          businessId,
          image,
          "GALLERY",
          item.sortOrder,
        );
        setFeedback({ tone: "success", message: "Photo replaced." });
        onChanged();
      } catch (error) {
        setFeedback({ tone: "error", message: directoryErrorMessage(error, "That change didn't save. Try again.") });
      } finally {
        setBusy(false);
      }
    })();
  }
}

function MediaSlot({
  businessId,
  mediaId,
  cover = false,
  busy,
  onPress,
}: {
  businessId: string;
  mediaId: string | null | undefined;
  cover?: boolean;
  busy: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityLabel={cover ? "Change cover image" : "Change logo"}
      disabled={busy}
      onPress={onPress}
      style={[
        styles.slot,
        cover && styles.slotCover,
        { backgroundColor: theme.elevated, borderColor: theme.border },
      ]}
    >
      {mediaId ? (
        <BusinessImage businessId={businessId} mediaId={mediaId} style={styles.slotImage} label="Business image" />
      ) : (
        <Ionicons name="image-outline" size={26} color={theme.textMuted} />
      )}
      <View
        style={[styles.slotBadge, { backgroundColor: theme.brand }]}
      >
        <Ionicons name="camera" size={12} color={StaticColors.white} />
      </View>
    </Pressable>
  );
}

function GalleryPhotoRow({
  businessId,
  item,
  index,
  count,
  busy,
  onRemove,
  onSetCover,
  onMoveUp,
  onMoveDown,
  onReplace,
}: {
  businessId: string;
  item: BusinessMedia;
  index: number;
  count: number;
  busy: boolean;
  onRemove: () => void;
  onSetCover: () => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onReplace: () => void;
}) {
  const theme = useTheme();
  return (
    <View
      style={[
        styles.galleryRow,
        { borderColor: theme.border, backgroundColor: theme.elevated },
      ]}
    >
      <BusinessImage businessId={businessId} mediaId={item.mediaId} style={styles.galleryThumb} label="Gallery photo" />
      <View style={styles.galleryMeta}>
        <Text style={[styles.galleryTitle, { color: theme.text }]}>
          Photo {index + 1}
        </Text>
        <View style={styles.galleryActions}>
          <DirectoryChip label="Use as banner" onPress={onSetCover} />
          <DirectoryChip label="Replace" onPress={onReplace} />
        </View>
        <View style={styles.galleryActions}>
          <DirectoryChip
            label="↑"
            onPress={onMoveUp}
            disabled={busy || index === 0}
          />
          <DirectoryChip
            label="↓"
            onPress={onMoveDown}
            disabled={busy || index === count - 1}
          />
          <Pressable
            accessibilityLabel="Remove photo"
            disabled={busy}
            onPress={onRemove}
            style={styles.removeButton}
          >
            <Ionicons name="trash-outline" size={18} color={theme.error} />
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: Spacing.two },
  slot: {
    width: 96,
    height: 96,
    borderRadius: BorderRadius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
    overflow: "visible",
  },
  slotCover: { width: "100%", height: 140, overflow: "hidden" },
  slotImage: { width: "100%", height: "100%", borderRadius: BorderRadius.lg },
  slotBadge: {
    position: "absolute",
    right: -6,
    bottom: -6,
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  galleryRow: {
    flexDirection: "row",
    gap: Spacing.three,
    padding: Spacing.two,
    borderRadius: BorderRadius.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  galleryThumb: { width: 72, height: 72, borderRadius: BorderRadius.sm },
  galleryMeta: { flex: 1, gap: Spacing.one },
  galleryTitle: { fontSize: 14, fontFamily: Fonts.semiBold },
  galleryActions: { flexDirection: "row", gap: Spacing.two, alignItems: "center" },
  removeButton: { padding: Spacing.one },
});
