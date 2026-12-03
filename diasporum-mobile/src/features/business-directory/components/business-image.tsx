import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Image,
  StyleSheet,
  View,
  type ImageStyle,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { useSession } from "@/core/session/session-provider";
import { useTheme } from "@/hooks/use-theme";
import { createDirectoryApi } from "../services/directory-api";

interface Props {
  businessId: string;
  mediaId: string | null;
  style?: StyleProp<ImageStyle>;
  label?: string;
  /** Placeholder icon size when there is no image. */
  iconSize?: number;
}

/**
 * Public-safe image loading: the directory endpoint authorizes the parent
 * profile and returns a short-lived signed URL. Keyed by media id so a new
 * image never inherits the previous one's failed/loaded state.
 */
export function BusinessImage(props: Props) {
  return <BusinessImageInner key={`${props.businessId}:${props.mediaId ?? "none"}`} {...props} />;
}

function BusinessImageInner({
  businessId,
  mediaId,
  style,
  label = "Business image",
  iconSize = 28,
}: Props) {
  const theme = useTheme();
  const { apiClient } = useSession();
  const [uri, setUri] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  // Signed URLs expire: when the image fails to render, fetch one fresh URL.
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    if (!mediaId) return;
    createDirectoryApi(apiClient)
      .mediaUrl(businessId, mediaId)
      .then((result) => {
        if (!cancelled) setUri(result.downloadUrl);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [apiClient, businessId, mediaId, attempt]);

  const placeholderStyle = [
    styles.placeholder,
    style as StyleProp<ViewStyle>,
    { backgroundColor: theme.backgroundElement },
  ];

  if (!mediaId || failed) {
    return (
      <View style={placeholderStyle} accessibilityLabel={mediaId ? `${label} unavailable` : `No ${label.toLowerCase()}`}>
        <Ionicons name={mediaId ? "image-outline" : "storefront-outline"} size={iconSize} color={theme.textMuted} />
      </View>
    );
  }
  if (!uri) {
    return (
      <View style={placeholderStyle} accessibilityLabel={`Loading ${label.toLowerCase()}`}>
        <ActivityIndicator color={theme.primary} />
      </View>
    );
  }
  return (
    <Image
      source={{ uri }}
      style={[styles.image, style]}
      resizeMode="cover"
      accessibilityLabel={label}
      onError={() => {
        if (attempt === 0) {
          setUri(null);
          setAttempt(1);
        } else {
          setFailed(true);
        }
      }}
    />
  );
}

const styles = StyleSheet.create({
  image: { width: "100%", height: "100%" },
  placeholder: {
    width: "100%",
    height: "100%",
    alignItems: "center",
    justifyContent: "center",
  },
});
