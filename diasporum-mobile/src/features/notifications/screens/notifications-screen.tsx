/**
 * NotificationsScreen — the in-app inbox for social activity (follows,
 * comments, replies, reactions, messages) and other module notifications.
 * Tapping a row marks it read and opens its target; "Mark all read" clears
 * the badge. Live: a new notification refreshes the list.
 */

import React, { useCallback } from "react";
import { ActivityIndicator, FlatList, Pressable, RefreshControl, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";

import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { safeBack } from "@/core/navigation/safe-back";
import { timeAgo } from "@/features/feed/utils/time-ago";
import { useTheme } from "@/hooks/use-theme";
import { RowSkeleton, StateView } from "@/shared/components/screen-states";
import { BrandColors } from "@/shared/theme/colors";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { useNotifications } from "../hooks/use-notifications";
import type { NotificationView } from "../types/notification-types";
import { notificationIcon, notificationRoute } from "../utils/notification-route";

function NotificationRow({
  item,
  onPress,
}: {
  item: NotificationView;
  onPress: (n: NotificationView) => void;
}) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={() => onPress(item)}
      style={({ pressed }) => [
        styles.row,
        { borderBottomColor: theme.border },
        !item.read && { backgroundColor: theme.primarySurface },
        pressed && styles.pressed,
      ]}
      accessibilityRole="button"
      accessibilityLabel={`${item.read ? "" : "Unread. "}${item.title}`}
      testID={`notification-${item.id}`}
    >
      <View style={[styles.icon, { backgroundColor: item.read ? theme.backgroundElement : theme.background }]}>
        <Ionicons name={notificationIcon(item.type)} size={20} color={theme.primary} />
      </View>
      <View style={styles.body}>
        <ThemedText style={[styles.title, !item.read && styles.titleUnread]} numberOfLines={2}>
          {item.title}
        </ThemedText>
        {item.body ? (
          <ThemedText style={styles.preview} themeColor="textSecondary" numberOfLines={2}>
            {item.body}
          </ThemedText>
        ) : null}
        <ThemedText style={styles.time} themeColor="textSecondary">
          {timeAgo(item.createdAt)}
        </ThemedText>
      </View>
      {!item.read ? (
        <View style={[styles.dot, { backgroundColor: BrandColors.primary }]} testID="unread-dot" />
      ) : null}
    </Pressable>
  );
}

export default function NotificationsScreen() {
  const theme = useTheme();
  const n = useNotifications();

  const open = useCallback(
    (item: NotificationView) => {
      void n.markRead(item.id);
      const href = notificationRoute(item);
      if (href) router.push(href as never);
    },
    [n],
  );

  return (
    <ThemedView style={styles.root}>
      <StatusBar style="auto" />
      <SafeAreaView style={styles.root} edges={["top"]}>
        <View style={styles.header}>
          <Pressable
            onPress={safeBack}
            hitSlop={8}
            style={[styles.circle, { backgroundColor: theme.backgroundElement }]}
            accessibilityRole="button"
            accessibilityLabel="Back"
          >
            <Ionicons name="chevron-back" size={22} color={theme.text} />
          </Pressable>
          <ThemedText style={styles.headerTitle} accessibilityRole="header">
            Notifications
          </ThemedText>
          {n.unread ? (
            <Pressable
              onPress={() => void n.markAllRead()}
              hitSlop={8}
              style={({ pressed }) => [styles.markAll, pressed && styles.pressed]}
              accessibilityRole="button"
            >
              <ThemedText style={[styles.markAllText, { color: theme.primary }]}>
                Mark all read
              </ThemedText>
            </Pressable>
          ) : null}
        </View>

        {n.loading && n.items.length === 0 ? (
          <RowSkeleton rows={7} avatarSize={40} label="Loading notifications" />
        ) : n.error && n.items.length === 0 ? (
          <StateView
            icon="cloud-offline-outline"
            tone="error"
            title="Couldn't load notifications"
            body={n.error}
            actionLabel="Try again"
            actionIcon="refresh"
            onAction={n.refresh}
          />
        ) : (
          <FlatList
            data={n.items}
            keyExtractor={(i) => i.id}
            renderItem={({ item }) => <NotificationRow item={item} onPress={open} />}
            onEndReached={n.loadMore}
            onEndReachedThreshold={0.4}
            refreshControl={
              <RefreshControl
                refreshing={n.refreshing}
                onRefresh={n.refresh}
                tintColor={BrandColors.primary}
                colors={[BrandColors.primary]}
              />
            }
            contentContainerStyle={n.items.length === 0 ? styles.emptyContent : styles.content}
            ListEmptyComponent={
              <StateView
                icon="notifications-outline"
                tone="primary"
                title="You're all caught up"
                body="New followers, comments, reactions and messages will show up here."
              />
            }
            ListFooterComponent={
              n.loadingMore ? (
                <ActivityIndicator style={styles.footer} color={BrandColors.primary} />
              ) : n.error ? (
                <ThemedText style={styles.footerText} themeColor="textSecondary">
                  {n.error} Pull to retry.
                </ThemedText>
              ) : undefined
            }
          />
        )}
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    minHeight: 56,
  },
  circle: {
    width: 40,
    height: 40,
    borderRadius: BorderRadius.full,
    alignItems: "center",
    justifyContent: "center",
  },
  headerTitle: { flex: 1, fontSize: 22, lineHeight: 28, fontWeight: "800" },
  markAll: { paddingHorizontal: Spacing.two, paddingVertical: Spacing.one },
  markAllText: { fontSize: 13, fontWeight: "700" },
  content: { paddingBottom: Spacing.five },
  emptyContent: { flexGrow: 1 },
  row: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
    paddingHorizontal: Spacing.three,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  icon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  body: { flex: 1, minWidth: 0, gap: 2 },
  title: { fontSize: 15, lineHeight: 20, fontWeight: "500" },
  titleUnread: { fontWeight: "700" },
  preview: { fontSize: 14, lineHeight: 19 },
  time: { fontSize: 12, lineHeight: 16, marginTop: 2 },
  dot: { width: 9, height: 9, borderRadius: 5, marginTop: 6 },
  pressed: { opacity: 0.7 },
  footer: { padding: Spacing.four },
  footerText: { textAlign: "center", padding: Spacing.three, fontSize: 13 },
});
