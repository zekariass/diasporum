/**
 * NotificationsScreen — the in-app inbox, grouped by day (Today / Yesterday /
 * This week / Earlier). Unread rows carry a soft tint and a dot; tapping a row
 * marks it read and opens its target, long-press opens a small action sheet.
 * "Mark all read" lives in the header, and an All / Unread filter narrows the
 * list on the server. Live: a new notification merges onto the top.
 * Design: Figma section "17 · Notifications".
 */

import React, { useCallback, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  SectionList,
  StyleSheet,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";

import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { Fonts } from "@/constants/theme";
import { NavBackButton } from "@/core/navigation/nav-drawer-button";
import { timeAgo } from "@/features/feed/utils/time-ago";
import { useTheme } from "@/hooks/use-theme";
import { ActionSheet } from "@/shared/components/social/action-sheet";
import { CountBadge, RowSkeleton, StateView } from "@/shared/components/screen-states";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";

import { useNotifications } from "../hooks/use-notifications";
import type { NotificationView } from "../types/notification-types";
import { groupNotifications } from "../utils/group-notifications";
import {
  notificationIcon,
  notificationRoute,
  notificationTone,
  toneColors,
} from "../utils/notification-route";
import { useNow } from "@/hooks/use-now";

function NotificationRow({
  item,
  onPress,
  onLongPress,
  onMarkRead,
}: {
  item: NotificationView;
  onPress: (n: NotificationView) => void;
  onLongPress: (n: NotificationView) => void;
  onMarkRead: (n: NotificationView) => void;
}) {
  const theme = useTheme();
  const tone = toneColors(notificationTone(item.type), theme);
  const now = useNow();
  const time = timeAgo(item.createdAt, now);
  return (
    <Pressable
      onPress={() => onPress(item)}
      onLongPress={() => onLongPress(item)}
      delayLongPress={350}
      style={({ pressed }) => [
        styles.row,
        { borderBottomColor: theme.borderSubtle },
        pressed && { backgroundColor: theme.pressed },
      ]}
      accessibilityRole="button"
      accessibilityLabel={`${item.read ? "" : "Unread. "}${item.title}.${item.body ? ` ${item.body}.` : ""} ${time}`}
      accessibilityActions={item.read ? undefined : [{ name: "activate", label: "Open" }, { name: "markRead", label: "Mark as read" }]}
      onAccessibilityAction={(e) => {
        if (e.nativeEvent.actionName === "markRead") onMarkRead(item);
        else onPress(item);
      }}
      testID={`notification-${item.id}`}
    >
      {!item.read ? (
        <View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, styles.tint, { backgroundColor: theme.brandSubtle }]}
        />
      ) : null}
      <View style={[styles.icon, { backgroundColor: tone.bg }]}>
        <Ionicons name={notificationIcon(item.type)} size={22} color={tone.fg} />
      </View>
      <View style={styles.body}>
        <ThemedText
          style={[TextStyles.body, item.read ? styles.titleRead : styles.titleUnread]}
          numberOfLines={2}
        >
          {item.title}
        </ThemedText>
        {item.body ? (
          <ThemedText style={TextStyles.secondary} themeColor="textSecondary" numberOfLines={1}>
            {item.body}
          </ThemedText>
        ) : null}
      </View>
      <View style={styles.meta}>
        <ThemedText style={TextStyles.caption} themeColor="textTertiary">
          {time}
        </ThemedText>
        {!item.read ? (
          <View style={[styles.dot, { backgroundColor: theme.brand }]} testID="unread-dot" />
        ) : (
          <View style={styles.dot} />
        )}
      </View>
    </Pressable>
  );
}

function FilterChip({
  label,
  selected,
  count,
  onPress,
  testID,
}: {
  label: string;
  selected: boolean;
  count?: number;
  onPress: () => void;
  testID?: string;
}) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}
      accessibilityRole="tab"
      accessibilityState={{ selected }}
      accessibilityLabel={count ? `${label}, ${count}` : label}
      testID={testID}
      style={({ pressed }) => [
        styles.chip,
        { backgroundColor: selected ? theme.brand : theme.backgroundElement },
        pressed && styles.pressed,
      ]}
    >
      <ThemedText
        style={[TextStyles.labelSmall, { color: selected ? theme.textOnBrand : theme.text }]}
      >
        {label}
      </ThemedText>
      {count ? (
        <CountBadge
          count={count}
          style={selected ? { backgroundColor: theme.textOnBrand } : undefined}
          testID={`chip-count-${label.toLowerCase()}`}
        />
      ) : null}
    </Pressable>
  );
}

export default function NotificationsScreen() {
  const theme = useTheme();
  const n = useNotifications();
  const [sheetItem, setSheetItem] = useState<NotificationView | null>(null);

  const open = useCallback(
    (item: NotificationView) => {
      void n.markRead(item.id);
      const href = notificationRoute(item);
      if (href) router.push(href as never);
    },
    [n],
  );

  const sections = useMemo(() => groupNotifications(n.items), [n.items]);
  const sheetRoute = sheetItem ? notificationRoute(sheetItem) : null;
  const sheetGroups = sheetItem
    ? [
        [
          ...(sheetItem.read
            ? []
            : [
                {
                  key: "read",
                  label: "Mark as read",
                  icon: "checkmark" as const,
                  onPress: () => void n.markRead(sheetItem.id),
                },
              ]),
          ...(sheetRoute
            ? [
                {
                  key: "open",
                  label: "Open",
                  icon: "open-outline" as const,
                  onPress: () => open(sheetItem),
                },
              ]
            : []),
        ],
      ]
    : [];

  const showFilters = n.filter === "unread" || n.items.length > 0 || n.unreadCount > 0;

  return (
    <ThemedView style={styles.root}>
      <StatusBar style="auto" />
      <SafeAreaView style={styles.root} edges={["top"]}>
        <View style={styles.header}>
          <NavBackButton />
          <ThemedText style={[TextStyles.title, styles.headerTitle]} accessibilityRole="header">
            Notifications
          </ThemedText>
          {n.unread ? (
            <Pressable
              onPress={() => void n.markAllRead()}
              hitSlop={4}
              style={({ pressed }) => [styles.markAll, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel="Mark all notifications as read"
            >
              <Ionicons name="checkmark-done" size={18} color={theme.brand} />
              <ThemedText style={[TextStyles.labelSmall, { color: theme.brand }]}>
                Mark all read
              </ThemedText>
            </Pressable>
          ) : null}
        </View>

        {showFilters ? (
          <View style={styles.chips} accessibilityRole="tablist">
            <FilterChip
              label="All"
              selected={n.filter === "all"}
              onPress={() => n.setFilter("all")}
              testID="filter-all"
            />
            <FilterChip
              label="Unread"
              selected={n.filter === "unread"}
              count={n.unreadCount}
              onPress={() => n.setFilter("unread")}
              testID="filter-unread"
            />
          </View>
        ) : null}

        {n.loading && n.items.length === 0 ? (
          <RowSkeleton rows={7} avatarSize={44} label="Loading notifications" />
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
          <SectionList
            sections={sections}
            keyExtractor={(i) => i.id}
            stickySectionHeadersEnabled={false}
            renderSectionHeader={({ section }) => (
              <View style={[styles.groupHeader, { backgroundColor: theme.background }]}>
                <ThemedText
                  style={TextStyles.labelSmall}
                  themeColor="textSecondary"
                  accessibilityRole="header"
                >
                  {section.title}
                </ThemedText>
              </View>
            )}
            renderItem={({ item }) => (
              <NotificationRow
                item={item}
                onPress={open}
                onLongPress={setSheetItem}
                onMarkRead={(i) => void n.markRead(i.id)}
              />
            )}
            onEndReached={n.loadMore}
            onEndReachedThreshold={0.4}
            refreshControl={
              <RefreshControl
                refreshing={n.refreshing}
                onRefresh={n.refresh}
                tintColor={theme.brand}
                colors={[theme.brand]}
              />
            }
            contentContainerStyle={n.items.length === 0 ? styles.emptyContent : styles.content}
            ListEmptyComponent={
              n.filter === "unread" ? (
                <StateView
                  icon="checkmark-done-outline"
                  tone="primary"
                  title="No unread notifications"
                  body="You've seen everything. Older notifications are in All."
                  secondaryLabel="Show all"
                  onSecondary={() => n.setFilter("all")}
                />
              ) : (
                <StateView
                  icon="notifications-outline"
                  tone="primary"
                  title="You're all caught up"
                  body="New followers, comments, reactions, messages and updates will show up here."
                />
              )
            }
            ListFooterComponent={
              n.loadingMore ? (
                <ActivityIndicator style={styles.footer} color={theme.brand} />
              ) : n.error ? (
                <ThemedText style={styles.footerText} themeColor="textSecondary">
                  {n.error} Pull to retry.
                </ThemedText>
              ) : undefined
            }
          />
        )}
      </SafeAreaView>
      <ActionSheet
        visible={sheetItem !== null && sheetGroups[0].length > 0}
        onClose={() => setSheetItem(null)}
        title={sheetItem?.title}
        groups={sheetGroups}
        testID="notification-actions"
      />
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
  headerTitle: { flex: 1 },
  markAll: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.one,
    minHeight: 44,
    paddingHorizontal: Spacing.two,
  },
  chips: {
    flexDirection: "row",
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingBottom: Spacing.two,
  },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    minHeight: 36,
    paddingHorizontal: 14,
    borderRadius: BorderRadius.full,
  },
  content: { paddingBottom: Spacing.five },
  emptyContent: { flexGrow: 1 },
  groupHeader: {
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.three,
    paddingBottom: Spacing.two,
  },
  row: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
    minHeight: 64,
    paddingHorizontal: Spacing.three,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  tint: { opacity: 0.55 },
  icon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  body: { flex: 1, minWidth: 0, gap: 2 },
  titleUnread: { fontFamily: Fonts.semiBold },
  titleRead: { fontFamily: Fonts.regular },
  meta: { alignItems: "flex-end", gap: Spacing.two },
  dot: { width: 8, height: 8, borderRadius: 4 },
  pressed: { opacity: 0.7 },
  footer: { padding: Spacing.four },
  footerText: { textAlign: "center", padding: Spacing.three, fontSize: 13 },
});
