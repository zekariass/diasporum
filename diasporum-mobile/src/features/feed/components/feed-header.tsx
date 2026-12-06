/**
 * FeedHeader — Figma "Top App Bar / Home": what is being viewed on the
 * left (opens the community switcher), search and notifications on the right.
 * The feature drawer stays reachable by swiping from the left edge; every
 * destination in it is also on the Discover tab.
 */
import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { useNavigationDrawers } from "@/core/navigation/drawer-context";
import { useSession } from "@/core/session/session-provider";
import { useActivity } from "@/features/notifications/hooks/use-activity";
import { BorderRadius, Space } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import { useActiveCommunityName } from "../hooks/use-active-community-name";
import { useViewingAll } from "../hooks/use-viewing-all";
import { CommunityAvatar } from "@/features/communities/components/community-avatar";

export function FeedHeader() {
  const theme = useTheme();
  const router = useRouter();
  const { openCommunity } = useNavigationDrawers();
  const { notificationsUnread } = useActivity();
  const { session } = useSession();
  const viewingAll = useViewingAll();
  const activeName = useActiveCommunityName() ?? "Your community";
  const name = viewingAll ? "All my communities" : activeName;

  return (
    <View style={styles.row}>
      <Pressable
        onPress={openCommunity}
        style={({ pressed }) => [styles.switcher, pressed && styles.pressed]}
        accessibilityRole="button"
        accessibilityLabel="Switch community"
        accessibilityValue={{ text: name }}
      >
        {viewingAll ? (
          <View style={[styles.allIcon, { backgroundColor: theme.brand }]}>
            <Ionicons name="layers-outline" size={18} color={theme.textOnBrand} />
          </View>
        ) : (
          <CommunityAvatar communityId={session?.activeCommunityId} name={name} size={32} shape="rounded" />
        )}
        <View style={styles.copy}>
          <ThemedText style={TextStyles.badge} themeColor="textSecondary">
            Viewing
          </ThemedText>
          <View style={styles.nameRow}>
            <ThemedText style={[TextStyles.headline, styles.name]} numberOfLines={1}>
              {name}
            </ThemedText>
            <Ionicons name="chevron-down" size={16} color={theme.text} />
          </View>
        </View>
      </Pressable>

      <View style={styles.actions}>
        <Pressable
          onPress={() => router.push("/(app)/(tabs)/explore" as never)}
          style={({ pressed }) => [styles.action, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel="Search"
        >
          <Ionicons name="search-outline" size={22} color={theme.text} />
        </Pressable>
        <Pressable
          onPress={() => router.push("/(app)/notifications" as never)}
          style={({ pressed }) => [styles.action, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel={
            notificationsUnread > 0
              ? `Notifications, ${notificationsUnread} unread`
              : "Notifications"
          }
        >
          <Ionicons name="notifications-outline" size={22} color={theme.text} />
          {notificationsUnread > 0 ? (
            <View
              testID="notifications-badge"
              style={[styles.dot, { backgroundColor: theme.brand, borderColor: theme.background }]}
            />
          ) : null}
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    height: 56,
    paddingLeft: Space.lg,
    paddingRight: Space.sm,
    gap: Space.sm,
  },
  switcher: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: Space.sm },
  copy: { flexShrink: 1, minWidth: 0 },
  allIcon: { width: 32, height: 32, borderRadius: BorderRadius.md, alignItems: "center", justifyContent: "center" },
  nameRow: { flexDirection: "row", alignItems: "center", gap: Space.xs },
  name: { flexShrink: 1 },
  actions: { flexDirection: "row", alignItems: "center", gap: 2 },
  action: {
    width: 40,
    height: 40,
    borderRadius: BorderRadius.full,
    alignItems: "center",
    justifyContent: "center",
  },
  dot: { position: "absolute", top: 7, right: 7, width: 10, height: 10, borderRadius: 5, borderWidth: 1.5 },
  pressed: { opacity: 0.55 },
});
