/**
 * Full-width banner cropper. The frame matches how the cover is shown on the
 * business profile (full screen width, COVER_ASPECT), so what the owner frames
 * here is exactly what visitors see. Drag to reposition, pinch or use the
 * zoom buttons to scale; the crop is rendered on-device before upload.
 */
import { AccentColors, type ThemeTokens, whiteAlpha, blackAlpha } from '@/constants/theme';
import React, { useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, useWindowDimensions, View } from "react-native";
import { Image } from "expo-image";
import { Ionicons } from "@expo/vector-icons";

import {
  GestureDetector,
  GestureHandlerRootView,
  usePanGesture,
  usePinchGesture,
  useSimultaneousGestures,
} from "react-native-gesture-handler";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { SafeAreaView } from "react-native-safe-area-context";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from '@/hooks/use-theme';
import { useThemedStyles } from '@/hooks/use-themed-styles';
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import type { SelectedImage } from "../types/directory-types";
import { COVER_ASPECT } from "../utils/directory-format";
import { SheetModal } from "@/shared/components/sheet-modal";

const MAX_ZOOM = 5;
const OUTPUT_WIDTH = 1600;

export interface CropSource {
  uri: string;
  width: number;
  height: number;
  mimeType: string;
}

/** Types the backend accepts for BUSINESS media (must match MediaService.ALLOWED). */
const UPLOADABLE_MIME = ["image/jpeg", "image/png", "image/webp"];

/** Crop rectangle in source pixels for a frame of `frameW × frameH` points. */
export function bannerCropRect(
  source: { width: number; height: number },
  frame: { width: number; height: number },
  zoom: number,
  offset: { x: number; y: number },
) {
  const scale = Math.max(frame.width / source.width, frame.height / source.height) * zoom;
  const width = Math.min(source.width, frame.width / scale);
  const height = Math.min(source.height, frame.height / scale);
  const originX = (source.width * scale - frame.width) / 2 - offset.x;
  const originY = (source.height * scale - frame.height) / 2 - offset.y;
  const clamp = (value: number, max: number) => Math.max(0, Math.min(max, value));
  return {
    originX: Math.round(clamp(originX / scale, source.width - width)),
    originY: Math.round(clamp(originY / scale, source.height - height)),
    width: Math.round(width),
    height: Math.round(height),
  };
}

/** Animate the crop frame to a new zoom, reclamping the offsets. */
function animateFrame(
  zoom: SharedValue<number>,
  x: SharedValue<number>,
  y: SharedValue<number>,
  base: { w: number; h: number },
  frame: { w: number; h: number },
  nextZoom: number,
) {
  const maxX = Math.max(0, (base.w * nextZoom - frame.w) / 2);
  const maxY = Math.max(0, (base.h * nextZoom - frame.h) / 2);
  const clamp = (value: number, max: number) => Math.min(max, Math.max(-max, value));
  zoom.value = withTiming(nextZoom, { duration: 170 });
  x.value = withTiming(clamp(x.value, maxX), { duration: 170 });
  y.value = withTiming(clamp(y.value, maxY), { duration: 170 });
}

export function BannerCropModal({
  source,
  onCancel,
  onConfirm,
}: {
  source: CropSource | null;
  onCancel: () => void;
  onConfirm: (image: SelectedImage) => void;
}) {
  const styles = useThemedStyles(createStyles);
  return (
    <SheetModal visible={Boolean(source)} animationType="slide" onRequestClose={onCancel} statusBarTranslucent>
      <GestureHandlerRootView style={styles.root}>
        {source ? <Cropper key={source.uri} source={source} onCancel={onCancel} onConfirm={onConfirm} /> : null}
      </GestureHandlerRootView>
    </SheetModal>
  );
}

function Cropper({
  source,
  onCancel,
  onConfirm,
}: {
  source: CropSource;
  onCancel: () => void;
  onConfirm: (image: SelectedImage) => void;
}) {
  const theme = useTheme();
  const styles = useThemedStyles(createStyles);
  const { width: frameW } = useWindowDimensions();
  const frameH = Math.round(frameW / COVER_ASPECT);
  const baseScale = Math.max(frameW / source.width, frameH / source.height);
  const baseW = source.width * baseScale;
  const baseH = source.height * baseScale;

  const zoom = useSharedValue(1);
  const zoomStart = useSharedValue(1);
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const xStart = useSharedValue(0);
  const yStart = useSharedValue(0);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);

  const clampOffsets = (scale: number) => {
    "worklet";
    const maxX = Math.max(0, (baseW * scale - frameW) / 2);
    const maxY = Math.max(0, (baseH * scale - frameH) / 2);
    x.value = Math.min(maxX, Math.max(-maxX, x.value));
    y.value = Math.min(maxY, Math.max(-maxY, y.value));
  };

  const pan = usePanGesture({
    onActivate: () => {
      "worklet";
      xStart.value = x.value;
      yStart.value = y.value;
    },
    onUpdate: (event) => {
      "worklet";
      x.value = xStart.value + event.translationX;
      y.value = yStart.value + event.translationY;
      clampOffsets(zoom.value);
    },
  });
  const pinch = usePinchGesture({
    onActivate: () => {
      "worklet";
      zoomStart.value = zoom.value;
    },
    onUpdate: (event) => {
      "worklet";
      zoom.value = Math.min(MAX_ZOOM, Math.max(1, zoomStart.value * event.scale));
      clampOffsets(zoom.value);
    },
  });
  const gesture = useSimultaneousGestures(pan, pinch);

  const imageStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: x.value }, { translateY: y.value }, { scale: zoom.value }],
  }));

  const stepZoom = (factor: number) =>
    animateFrame(zoom, x, y, { w: baseW, h: baseH }, { w: frameW, h: frameH },
      Math.min(MAX_ZOOM, Math.max(1, zoom.value * factor)));
  const reset = () =>
    animateFrame(zoom, x, y, { w: baseW, h: baseH }, { w: frameW, h: frameH }, 1);

  const confirm = async () => {
    setSaving(true);
    setFailed(false);
    try {
      const rect = bannerCropRect(source, { width: frameW, height: frameH }, zoom.value, {
        x: x.value,
        y: y.value,
      });
      // Lazy: the package resolves its native module on import, which crashes
      // app builds that predate the dependency — load it only on first crop.
      const { ImageManipulator, SaveFormat } = await import("expo-image-manipulator");
      const context = ImageManipulator.manipulate(source.uri).crop(rect);
      if (rect.width > OUTPUT_WIDTH) context.resize({ width: OUTPUT_WIDTH });
      const image = await context.renderAsync();
      const result = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.85 });
      onConfirm({ uri: result.uri, mimeType: "image/jpeg" });
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  };

  // Older app builds lack the ExpoImageManipulator native module — let the
  // owner still upload the photo uncropped instead of dead-ending.
  const useAsIs = () => onConfirm({ uri: source.uri, mimeType: source.mimeType });

  return (
    <SafeAreaView style={styles.root} edges={["top", "bottom"]}>
      <View style={styles.header}>
        <Pressable onPress={onCancel} hitSlop={10} accessibilityRole="button" disabled={saving}>
          <ThemedText style={styles.headerAction}>Cancel</ThemedText>
        </Pressable>
        <ThemedText style={styles.headerTitle}>Adjust banner</ThemedText>
        <Pressable
          onPress={() => void confirm()}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel="Use this crop"
          disabled={saving}
        >
          {saving ? (
            <ActivityIndicator color={theme.staticWhite} />
          ) : (
            <ThemedText style={[styles.headerAction, styles.headerPrimary]}>Done</ThemedText>
          )}
        </Pressable>
      </View>

      <View style={styles.stage}>
        <GestureDetector gesture={gesture}>
          <View style={[styles.frameArea, { height: frameH + Spacing.six * 2 }]}>
            <Animated.View
              style={[
                styles.imageWrap,
                { width: baseW, height: baseH, left: (frameW - baseW) / 2, top: Spacing.six + (frameH - baseH) / 2 },
                imageStyle,
              ]}
            >
              <Image source={{ uri: source.uri }} style={styles.fill} contentFit="fill" />
            </Animated.View>
            <View pointerEvents="none" style={[styles.shade, { top: 0, height: Spacing.six }]} />
            <View pointerEvents="none" style={[styles.shade, { bottom: 0, height: Spacing.six }]} />
            <View pointerEvents="none" style={[styles.frame, { top: Spacing.six, height: frameH }]}>
              <View style={[styles.gridV, { left: "33.33%" }]} />
              <View style={[styles.gridV, { left: "66.66%" }]} />
              <View style={[styles.gridH, { top: "33.33%" }]} />
              <View style={[styles.gridH, { top: "66.66%" }]} />
            </View>
          </View>
        </GestureDetector>
        {failed ? (
          <View style={styles.helpBox}>
            <ThemedText style={styles.help}>
              Cropping isn’t available in this app build. Update the app to adjust the banner.
            </ThemedText>
            {UPLOADABLE_MIME.includes(source.mimeType) ? (
              <Pressable
                onPress={useAsIs}
                hitSlop={10}
                accessibilityRole="button"
                disabled={saving}
              >
                <ThemedText style={styles.helpAction}>Use photo as-is</ThemedText>
              </Pressable>
            ) : null}
          </View>
        ) : (
          <ThemedText style={styles.help}>Drag to reposition · Pinch to zoom</ThemedText>
        )}
      </View>

      <View style={styles.toolbar}>
        <ToolButton icon="remove" label="Zoom out" onPress={() => stepZoom(1 / 1.25)} />
        <ToolButton icon="refresh" label="Reset" onPress={reset} />
        <ToolButton icon="add" label="Zoom in" onPress={() => stepZoom(1.25)} />
      </View>
    </SafeAreaView>
  );
}

function ToolButton({
  icon,
  label,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
}) {
  const theme = useTheme();
  const styles = useThemedStyles(createStyles);
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [styles.tool, pressed && styles.toolPressed]}
    >
      <Ionicons name={icon} size={20} color={theme.staticWhite} />
      <ThemedText style={styles.toolLabel}>{label}</ThemedText>
    </Pressable>
  );
}

const createStyles = (theme: ThemeTokens) => StyleSheet.create({
  root: { flex: 1, backgroundColor: AccentColors.mediaBlack },
  fill: { width: "100%", height: "100%" },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.three,
  },
  headerTitle: { color: theme.staticWhite, fontSize: 16, fontWeight: "700" },
  headerAction: { color: whiteAlpha(0.8), fontSize: 15, minWidth: 56 },
  headerPrimary: { color: theme.primaryLight, fontWeight: "700", textAlign: "right" },
  stage: { flex: 1, justifyContent: "center", gap: Spacing.three },
  frameArea: { width: "100%", overflow: "hidden" },
  imageWrap: { position: "absolute" },
  shade: { position: "absolute", left: 0, right: 0, backgroundColor: blackAlpha(0.72) },
  frame: {
    position: "absolute",
    left: 0,
    right: 0,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: whiteAlpha(0.85),
  },
  gridV: { position: "absolute", top: 0, bottom: 0, width: StyleSheet.hairlineWidth, backgroundColor: whiteAlpha(0.35) },
  gridH: { position: "absolute", left: 0, right: 0, height: StyleSheet.hairlineWidth, backgroundColor: whiteAlpha(0.35) },
  help: { color: whiteAlpha(0.65), fontSize: 13, textAlign: "center", paddingHorizontal: Spacing.four },
  helpBox: { alignItems: "center", gap: Spacing.two },
  helpAction: { color: theme.primaryLight, fontSize: 14, fontWeight: "700" },
  toolbar: {
    flexDirection: "row",
    justifyContent: "center",
    gap: Spacing.three,
    paddingHorizontal: Spacing.three,
    paddingBottom: Spacing.three,
  },
  tool: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: BorderRadius.full,
    backgroundColor: whiteAlpha(0.1),
  },
  toolPressed: { backgroundColor: whiteAlpha(0.18) },
  toolLabel: { color: theme.staticWhite, fontSize: 13, fontWeight: "600" },
});
