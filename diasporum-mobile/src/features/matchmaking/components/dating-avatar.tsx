/**
 * The round picture of a dating member: their photo when this viewer may see
 * it, otherwise the platform avatar they chose.
 */
import React from "react";
import { StyleSheet, View } from "react-native";
import { Image } from "expo-image";
import { Ionicons } from "@expo/vector-icons";

import { appConfig } from "@/core/config/env";
import { useTheme } from "@/hooks/use-theme";

export const avatarUrl = (key: string) =>
  `${appConfig.apiBaseUrl}/api/v1/matchmaking/avatars/${encodeURIComponent(key)}.png`;

export function DatingAvatar({
  photoUrl,
  avatarKey,
  name,
  size,
  online = false,
}: {
  photoUrl?: string | null;
  avatarKey?: string | null;
  name: string;
  size: number;
  /** Realtime-confirmed presence only. */
  online?: boolean;
}) {
  const theme = useTheme();
  // Remembered by URL, so a refreshed (re-signed) photo gets another try.
  const [failed, setFailed] = React.useState<string[]>([]);
  const photo = photoUrl && !failed.includes(photoUrl) ? photoUrl : null;
  const avatar = avatarKey ? avatarUrl(avatarKey) : null;
  const uri = photo ?? (avatar && !failed.includes(avatar) ? avatar : null);
  const label = photo ? `${name} profile photo` : `${name} avatar`;
  const round = { width: size, height: size, borderRadius: size / 2 };
  const dot = Math.max(10, Math.round(size * 0.2));
  return (
    <View style={{ width: size, height: size }}>
      {uri ? (
        <Image
          source={{ uri }}
          style={[round, { backgroundColor: theme.brandSubtle }]}
          contentFit="cover"
          transition={150}
          cachePolicy="memory-disk"
          onError={() => setFailed((current) => [...current, uri])}
          accessibilityLabel={label}
        />
      ) : (
        <View
          style={[round, styles.fallback, { backgroundColor: theme.brandSubtle }]}
          accessible
          accessibilityLabel={label}
        >
          <Ionicons name="person" size={size * 0.45} color={theme.brand} />
        </View>
      )}
      {online ? (
        <View
          accessible
          accessibilityLabel="Online now"
          style={[
            styles.dot,
            {
              width: dot,
              height: dot,
              borderRadius: dot / 2,
              backgroundColor: theme.success,
              borderColor: theme.background,
            },
          ]}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fallback: { alignItems: "center", justifyContent: "center" },
  dot: { position: "absolute", right: 2, bottom: 2, borderWidth: 2 },
});
