/**
 * NotificationsScreen — the in-app inbox in the concept layout: a round back
 * button, the title and a round "mark all read" check; an All / Unread
 * segmented filter (Unread asks the server); and day groups (Today /
 * Yesterday / This week / Earlier) as rounded cards of rows. Unread rows are
 * bold with a dot; tapping a row marks it read and opens its target,
 * long-press opens a small action sheet. Live: a new notification merges
 * onto the top.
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
import { AppStatusBar } from "@/shared/components/app-status-bar";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";

import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { Fonts } from "@/constants/theme";
import { safeBackOrHome } from "@/core/navigation/safe-back";
import { timeAgo } from "@/features/feed/utils/time-ago";
import { useTheme } from "@/hooks/use-theme";
import { RoundIconButton, SectionOverline } from "@/shared/components/concept-kit";
import { ActionSheet } from "@/shared/components/social/action-sheet";
import { CountBadge, RowSkeleton, StateView } from "@/shared/components/screen-states";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";

import { useNotifications, type NotificationFilter } from "../hooks/use-notifications";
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
  first,
  last,
  onPress,
  onLongPress,
  onMarkRead,
}: {
  item: NotificationView;
  /** Position inside its day card — rounds the card's corners. */
  first: boolean;
  last: boolean;
  onPress: (n: NotificationView) => void;
  onLongPress: (n: NotificationView) => void;
  onMarkRead: (n: NotificationView) => void;
}) {
  const theme = useTheme();
  const tone = toneColors(notificationTone(item.type), theme);
  const now = useNow();
  const time = timeAgo(item.createdAt, now);
  return (
    <View
      style={[
        styles.card,
        { backgroundColor: theme.surfaceRaised, borderColor: theme.borderSubtle },
        first && styles.cardFirst,
        last && styles.cardLast,
      ]}
    >
      <Pressable
        onPress={() => onPress(item)}
        onLongPress={() => onLongPress(item)}
        delayLongPress={350}
        style={({ pressed }) => [styles.row, pressed && { backgroundColor: theme.pressed }]}
        accessibilityRole="button"
        accessibilityLabel={`${item.read ? "" : "Unread. "}${item.title}.${item.body ? ` ${item.body}.` : ""} ${time}`}
        accessibilityActions={item.read ? undefined : [{ name: "activate", label: "Open" }, { name: "markRead", label: "Mark as read" }]}
        onAccessibilityAction={(e) => {
          if (e.nativeEvent.actionName === "markRead") onMarkRead(item);
          else onPress(item);
        }}
        testID={`notification-${item.id}`}
      >
        <View style={[styles.icon, { backgroundColor: tone.bg }]}>
          <Ionicons name={notificationIcon(item.type)} size={20} color={tone.fg} />
        </View>
        <View style={styles.body}>
          <ThemedText
            style={[TextStyles.body, item.read ? styles.titleRead : styles.titleUnread]}
            numberOfLines={2}
          >
            {item.title}
          </ThemedText>
          {item.body ? (
            <ThemedText style={TextStyles.secondary} themeColor="textSecondary" numberOfLines={2}>
              {item.body}
            </ThemedText>
          ) : null}
          <ThemedText style={TextStyles.caption} themeColor="textTertiary">
            {time}
          </ThemedText>
        </View>
        {!item.read ? (
          <View style={[styles.dot, { backgroundColor: theme.brand }]} testID="unread-dot" />
        ) : (
          <View style={styles.dot} />
        )}
      </Pressable>
      {!last ? <View style={[styles.divider, { backgroundColor: theme.borderSubtle }]} /> : null}
    </View>
  );
}

const FILTERS: { value: NotificationFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "unread", label: "Unread" },
];

/** Concept segmented control: equal pills on a filled track, Unread with its count. */
function FilterTabs({
  value,
  unreadCount,
  onChange,
}: {
  value: NotificationFilter;
  unreadCount: number;
  onChange: (value: NotificationFilter) => void;
}) {
  const theme = useTheme();
  return (
    <View style={[styles.track, { backgroundColor: theme.surface }]} accessibilityRole="tablist">
      {FILTERS.map((option) => {
        const selected = option.value === value;
        const count = option.value === "unread" ? unreadCount : 0;
        return (
          <Pressable
            key={option.value}
            onPress={() => onChange(option.value)}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            accessibilityLabel={count ? `${option.label}, ${count}` : option.label}
            testID={`filter-${option.value}`}
            style={[styles.segment, selected && [styles.segmentSelected, { backgroundColor: theme.surfaceRaised }]]}
          >
            <ThemedText style={TextStyles.labelSmall} themeColor={selected ? "textPrimary" : "textSecondary"}>
              {option.label}
            </ThemedText>
            {count ? <CountBadge count={count} testID={`chip-count-${option.value}`} /> : null}
          </Pressable>
        );
      })}
    </View>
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
      <AppStatusBar />
      <SafeAreaView style={styles.root} edges={["top"]}>
        <View style={styles.header}>
          <RoundIconButton icon="chevron-back" label="Back" onPress={safeBackOrHome} />
          <ThemedText style={[TextStyles.title, styles.headerTitle]} accessibilityRole="header" numberOfLines={1}>
            Notifications
          </ThemedText>
          {n.unread ? (
            <RoundIconButton
              icon="checkmark-done"
              label="Mark all notifications as read"
              onPress={() => void n.markAllRead()}
            />
          ) : null}
        </View>

        {showFilters ? (
          <View style={styles.filters}>
            <FilterTabs value={n.filter} unreadCount={n.unreadCount} onChange={n.setFilter} />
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
              <SectionOverline>{section.title}</SectionOverline>
            )}
            renderItem={({ item, index, section }) => (
              <NotificationRow
                item={item}
                first={index === 0}
                last={index === section.data.length - 1}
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
    minHeight: 60,
  },
  headerTitle: { flex: 1 },
  filters: { paddingHorizontal: Spacing.three, paddingBottom: Spacing.one },
  track: { flexDirection: "row", gap: 2, padding: 3, borderRadius: BorderRadius.full },
  segment: {
    flex: 1,
    minHeight: 36,
    flexDirection: "row",
    gap: Spacing.two,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: BorderRadius.full,
  },
  segmentSelected: { elevation: 1 },
  content: { paddingBottom: Spacing.five },
  emptyContent: { flexGrow: 1 },
  card: {
    marginHorizontal: Spacing.three,
    borderLeftWidth: StyleSheet.hairlineWidth,
    borderRightWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  cardFirst: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopLeftRadius: BorderRadius.lg,
    borderTopRightRadius: BorderRadius.lg,
  },
  cardLast: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomLeftRadius: BorderRadius.lg,
    borderBottomRightRadius: BorderRadius.lg,
  },
  row: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
    minHeight: 64,
    paddingHorizontal: Spacing.three,
    paddingVertical: 14,
  },
  divider: { height: StyleSheet.hairlineWidth, marginLeft: Spacing.three + 40 + 12 },
  icon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  body: { flex: 1, minWidth: 0, gap: 2 },
  titleUnread: { fontFamily: Fonts.semiBold },
  titleRead: { fontFamily: Fonts.regular },
  dot: { width: 8, height: 8, borderRadius: 4, marginTop: 7 },
  footer: { padding: Spacing.four },
  footerText: { textAlign: "center", padding: Spacing.three, fontSize: 13 },
});
