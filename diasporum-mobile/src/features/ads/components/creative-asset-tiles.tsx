/**
 * Upload tiles for the creative editor. Each asset role gets a frame with the
 * shape it is displayed in: main images and thumbnails at the feed card's
 * wide ratio, logos as a square shown whole, carousel images as a strip.
 */

import React, { useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { Image } from "expo-image";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import type { AssetRole } from "../types/advertiser-types";
import { ROLE_LABELS } from "../utils/creative-form";
import { SPONSORED_IMAGE_ASPECT } from "./sponsored-card";
import { StaticColors, blackAlpha } from '@/constants/theme';

export interface TileAsset {
  mediaId: string;
  /** Local file or signed URL; null while resolving. */
  uri: string | null;
}

type IconName = React.ComponentProps<typeof Ionicons>["name"];

const ROLE_HINTS: Record<AssetRole, string> = {
  PRIMARY_IMAGE: "Wide image, about 1200 × 628 px",
  PRIMARY_VIDEO: "MP4 video",
  THUMBNAIL: "Cover shown before the video plays",
  CAROUSEL_IMAGE: "Square or wide images, at least two",
  LOGO: "Square logo, at least 200 × 200 px",
};

const ROLE_ICONS: Record<AssetRole, IconName> = {
  PRIMARY_IMAGE: "image-outline",
  PRIMARY_VIDEO: "videocam-outline",
  THUMBNAIL: "image-outline",
  CAROUSEL_IMAGE: "images-outline",
  LOGO: "ribbon-outline",
};

function TileImage({ uri, fit, label }: { uri: string | null; fit: "cover" | "contain"; label: string }) {
  const theme = useTheme();
  const [failed, setFailed] = useState<string | null>(null);
  if (!uri) {
    return (
      <View style={[StyleSheet.absoluteFill, styles.center]}>
        <ActivityIndicator size="small" color={theme.primary} />
      </View>
    );
  }
  if (failed === uri) {
    return (
      <View style={[StyleSheet.absoluteFill, styles.center]}>
        <Ionicons name="image-outline" size={24} color={theme.textSecondary} />
      </View>
    );
  }
  return (
    <Image
      source={{ uri }}
      style={StyleSheet.absoluteFill}
      contentFit={fit}
      transition={150}
      recyclingKey={uri}
      onError={() => setFailed(uri)}
      accessibilityLabel={label}
    />
  );
}

function OverlayButton({
  icon,
  label,
  onPress,
  disabled,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={6}
      style={({ pressed }) => [styles.overlayButton, (pressed || disabled) && styles.dim]}
    >
      <Ionicons name={icon} size={15} color={StaticColors.white} />
    </Pressable>
  );
}

export function AssetRoleTile({
  role,
  files,
  uploading,
  disabled,
  canAddMore,
  onAdd,
  onRemove,
}: {
  role: AssetRole;
  files: TileAsset[];
  uploading: boolean;
  disabled: boolean;
  /** Carousel only: whether another image fits under the asset limit. */
  canAddMore: boolean;
  onAdd: () => void;
  onRemove: (mediaId: string) => void;
}) {
  const theme = useTheme();
  const label = ROLE_LABELS[role];
  const lower = label.toLowerCase();
  const first = files[0];

  const header = (
    <View style={styles.head}>
      <View style={[styles.headIcon, { backgroundColor: theme.primarySurface }]}>
        <Ionicons name={ROLE_ICONS[role]} size={15} color={theme.primary} />
      </View>
      <View style={styles.headText}>
        <ThemedText style={styles.title}>{label}</ThemedText>
        <ThemedText style={styles.hint} themeColor="textSecondary">
          {ROLE_HINTS[role]}
        </ThemedText>
      </View>
    </View>
  );

  const empty = (shape: object, text: string) => (
    <Pressable
      onPress={onAdd}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={`Add ${lower}`}
      style={({ pressed }) => [
        styles.empty,
        shape,
        { borderColor: theme.primaryLight, backgroundColor: theme.primarySurface },
        (pressed || disabled) && styles.dim,
      ]}
    >
      {uploading ? (
        <ActivityIndicator color={theme.primary} accessibilityLabel={`Uploading ${lower}`} />
      ) : (
        <>
          <View style={[styles.plus, { backgroundColor: theme.primary }]}>
            <Ionicons name="add" size={18} color={StaticColors.white} />
          </View>
          <ThemedText style={[styles.emptyText, { color: theme.primaryDark }]}>{text}</ThemedText>
        </>
      )}
    </Pressable>
  );

  if (role === "CAROUSEL_IMAGE") {
    return (
      <View style={styles.block}>
        {header}
        <View style={styles.strip}>
          {files.map((f, i) => (
            <View
              key={f.mediaId}
              style={[styles.square, styles.frame, { backgroundColor: theme.backgroundElement }]}
            >
              <TileImage uri={f.uri} fit="cover" label={`Carousel image ${i + 1}`} />
              <View style={styles.cornerActions}>
                <OverlayButton
                  icon="close"
                  label={`Remove ${lower}`}
                  onPress={() => onRemove(f.mediaId)}
                  disabled={disabled}
                />
              </View>
            </View>
          ))}
          {canAddMore || uploading ? empty(styles.square, "Add") : null}
        </View>
      </View>
    );
  }

  if (role === "LOGO") {
    return (
      <View style={[styles.block, styles.logoBlock]}>
        {first ? (
          <View style={[styles.logo, styles.frame, styles.logoBorder, { backgroundColor: StaticColors.white, borderColor: theme.border }]}>
            {/* Shown whole (contain) — the same way the feed card renders it. */}
            <TileImage uri={first.uri} fit="contain" label="Logo" />
            {uploading ? (
              <View style={[StyleSheet.absoluteFill, styles.center, styles.scrim]}>
                <ActivityIndicator color={StaticColors.white} />
              </View>
            ) : null}
          </View>
        ) : (
          empty(styles.logo, "Logo")
        )}
        <View style={styles.logoSide}>
          {header}
          {first ? (
            <View style={styles.textActions}>
              <TextAction label={`Replace ${lower}`} text="Replace" onPress={onAdd} disabled={disabled} />
              <TextAction
                label={`Remove ${lower}`}
                text="Remove"
                danger
                onPress={() => onRemove(first.mediaId)}
                disabled={disabled}
              />
            </View>
          ) : null}
        </View>
      </View>
    );
  }

  const wide = role === "THUMBNAIL" ? { aspectRatio: 16 / 9 } : { aspectRatio: SPONSORED_IMAGE_ASPECT };
  return (
    <View style={styles.block}>
      {header}
      {first ? (
        <View style={[styles.wide, wide, styles.frame, { backgroundColor: theme.backgroundElement }]}>
          {role === "PRIMARY_VIDEO" ? (
            <View style={[StyleSheet.absoluteFill, styles.center, { gap: Spacing.one }]}>
              <Ionicons name="videocam" size={28} color={theme.primary} />
              <ThemedText style={styles.hint} themeColor="textSecondary">
                Video added
              </ThemedText>
            </View>
          ) : (
            <TileImage uri={first.uri} fit="cover" label={label} />
          )}
          {uploading ? (
            <View style={[StyleSheet.absoluteFill, styles.center, styles.scrim]}>
              <ActivityIndicator color={StaticColors.white} />
            </View>
          ) : null}
          <View style={styles.cornerActions}>
            <OverlayButton icon="swap-horizontal" label={`Replace ${lower}`} onPress={onAdd} disabled={disabled} />
            <OverlayButton
              icon="trash-outline"
              label={`Remove ${lower}`}
              onPress={() => onRemove(first.mediaId)}
              disabled={disabled}
            />
          </View>
        </View>
      ) : (
        empty([styles.wide, wide], `Add ${lower}`)
      )}
    </View>
  );
}

function TextAction({
  label,
  text,
  onPress,
  danger,
  disabled,
}: {
  label: string;
  text: string;
  onPress: () => void;
  danger?: boolean;
  disabled?: boolean;
}) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={6}
      style={disabled ? styles.dim : undefined}
    >
      <ThemedText style={[styles.textAction, { color: danger ? theme.error : theme.primary }]}>
        {text}
      </ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  block: { gap: Spacing.two },
  head: { flexDirection: "row", alignItems: "center", gap: Spacing.two },
  headIcon: {
    width: 28,
    height: 28,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  headText: { flex: 1 },
  title: { fontSize: 14, lineHeight: 20, fontWeight: "700" },
  hint: { fontSize: 12, lineHeight: 16 },
  center: { alignItems: "center", justifyContent: "center" },
  frame: { overflow: "hidden", borderRadius: BorderRadius.md },
  wide: { width: "100%" },
  square: { width: 96, height: 96 },
  strip: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.two },
  logoBlock: { flexDirection: "row", alignItems: "center", gap: Spacing.three },
  logo: { width: 84, height: 84 },
  logoBorder: { borderWidth: StyleSheet.hairlineWidth },
  logoSide: { flex: 1, gap: Spacing.two },
  textActions: { flexDirection: "row", gap: Spacing.three, paddingLeft: 36 },
  textAction: { fontSize: 14, lineHeight: 20, fontWeight: "700" },
  empty: {
    borderWidth: 1.5,
    borderStyle: "dashed",
    borderRadius: BorderRadius.md,
    alignItems: "center",
    justifyContent: "center",
    gap: Spacing.one + 2,
  },
  plus: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyText: { fontSize: 13, lineHeight: 18, fontWeight: "700" },
  cornerActions: {
    position: "absolute",
    top: Spacing.two,
    right: Spacing.two,
    flexDirection: "row",
    gap: Spacing.one + 2,
  },
  overlayButton: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: blackAlpha(0.62),
    alignItems: "center",
    justifyContent: "center",
  },
  scrim: { backgroundColor: blackAlpha(0.45) },
  dim: { opacity: 0.6 },
});
