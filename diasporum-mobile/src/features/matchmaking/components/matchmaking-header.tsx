/**
 * MatchmakingHeader — the shared Dating header: brand mark + section title on
 * the left, notifications bell (with unread dot) and the discovery-preferences
 * filter on the right. The filter is hidden on destinations that have no
 * discovery context (e.g. Matches).
 */

import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { ThemedText } from "@/components/themed-text";
import { NavBackCluster } from "@/core/navigation/nav-drawer-button";
import { BrandMark } from "@/features/authentication/components/brand-logo";
import { useActivity } from "@/features/notifications/hooks/use-activity";
import { useTheme } from "@/hooks/use-theme";
import { Spacing } from "@/shared/theme/spacing";
import { useThemedStyles } from '@/hooks/use-themed-styles';
import type { ThemeTokens } from '@/constants/theme';

function HeaderIconButton({
  icon,
  label,
  onPress,
  badge = false,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
  /** Small red unread indicator pinned to the glyph's upper edge. */
  badge?: boolean;
}) {
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={6}
      style={({ pressed }) => [
        styles.iconButton,
        { backgroundColor: theme.backgroundElement },
        pressed && { opacity: 0.65 },
      ]}
    >
      <Ionicons name={icon} size={21} color={theme.text} />
      {badge ? <View style={styles.unreadDot} /> : null}
    </Pressable>
  );
}

export function MatchmakingHeader({
  showFilter = true,
}: {
  showFilter?: boolean;
}) {
  const styles = useThemedStyles(createStyles);
  const { notificationsUnread } = useActivity();
  return (
    <View style={styles.header}>
      <View style={styles.brand}>
        <NavBackCluster />
        <BrandMark size={24} />
        <ThemedText style={styles.title}>Dating</ThemedText>
      </View>
      <View style={styles.actions}>
        <HeaderIconButton
          icon="notifications-outline"
          label="Notifications"
          badge={notificationsUnread > 0}
          onPress={() => router.push("/(app)/notifications" as never)}
        />
        {showFilter ? (
          <HeaderIconButton
            icon="options-outline"
            label="Discovery preferences"
            onPress={() =>
              router.push("/(app)/matchmaking/preferences" as never)
            }
          />
        ) : null}
      </View>
    </View>
  );
}

const createStyles = (theme: ThemeTokens) => StyleSheet.create({
  header: {
    minHeight: 58,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
  brand: { flexDirection: "row", alignItems: "center", gap: 9 },
  title: { fontSize: 22, lineHeight: 28, fontWeight: "800", letterSpacing: -0.4 },
  actions: { flexDirection: "row", alignItems: "center", gap: Spacing.two },
  iconButton: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: "center",
    justifyContent: "center",
  },
  unreadDot: {
    position: "absolute",
    top: 9,
    right: 10,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: theme.danger,
  },
});
