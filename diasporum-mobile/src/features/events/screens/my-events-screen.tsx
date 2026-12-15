/**
 * MyEventsScreen — events the user is going to or hosts.
 * Route: /(app)/events/my
 * Two tabs: Going (RSVPs: going, interested, waitlisted) and Hosting (events the
 * user created or manages, drafts included — publishable from the detail
 * screen). Each tab groups into upcoming, cancelled and past; past events come
 * last, most recent first. Cancelled events stay visible so nothing a person
 * planned around silently disappears.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Pressable, RefreshControl, SectionList, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { useRouter } from "expo-router";
import { safeBack } from "@/core/navigation/safe-back";

import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { useSession } from "@/core/session/session-provider";
import { createEventApi } from "../services/event-api";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import { useTheme } from "@/hooks/use-theme";
import type { EventItem } from "../types/event-types";
import { EventCard } from "../components/event-card";
import { EventsHeader } from "../components/events-header";
import { EventsBottomNav } from "../components/events-bottom-nav";
import { EventsEmpty, EventsError, EventsListFooter, EventsSkeleton } from "../components/event-states";
import { usePagedList } from "../hooks/use-paged-list";
import { useEventSave, withSaved } from "../hooks/use-event-save";
import { groupMyEvents, type MyEventsRole } from "../utils/event-groups";

const PAGE_SIZE = 20;
/** Sections that are not "what is coming": while none is loaded yet, more pages are fetched. */
const BEHIND_YOU = new Set(["Past", "Cancelled"]);
/** Pages fetched on the user's behalf looking for something upcoming (the server lists oldest first). */
const MAX_AUTO_PAGES = 3;

const itemId = (item: EventItem) => item.event.id;

const TABS: { role: MyEventsRole; label: string; accessibilityLabel: string }[] = [
  { role: "participating", label: "Going", accessibilityLabel: "Events you are going to" },
  { role: "organized", label: "Hosting", accessibilityLabel: "Events you host" },
];

export default function MyEventsScreen() {
  const theme = useTheme();
  const router = useRouter();
  const { apiClient } = useSession();
  const eventApi = useMemo(() => createEventApi(apiClient), [apiClient]);

  const [role, setRole] = useState<MyEventsRole>("participating");

  const fetchPage = useCallback(
    (cursor: string | null) => {
      const page = cursor ? Number(cursor) : 0;
      return eventApi
        .myEvents(role, page, PAGE_SIZE)
        .then((r) => ({ items: r.items, next: r.items.length > 0 ? String(page + 1) : null }));
    },
    [eventApi, role],
  );
  const list = usePagedList<EventItem>({
    fetchPage,
    getId: itemId,
    failureMessage: "We couldn't load your events. Check your connection and try again.",
  });
  const { items, updateItem, loadMore, hasMore, loading, loadingMore, refreshing } = list;

  const setSaved = useCallback(
    (eventId: string, saved: boolean) => updateItem(eventId, (row) => withSaved(row, saved)),
    [updateItem],
  );
  const toggleSave = useEventSave(eventApi, setSaved);

  const openDetail = useCallback(
    (eventId: string) => router.push(`/(app)/events/${eventId}` as never),
    [router],
  );

  const sections = useMemo(() => groupMyEvents(items, role), [items, role]);

  // The server lists oldest first, so a long history can fill the first pages
  // with past events while the upcoming ones wait further down: keep fetching
  // (a few pages) until something upcoming shows up.
  const autoPages = useRef<Record<MyEventsRole, number>>({ organized: 0, participating: 0 });
  const hasAhead = sections.some((s) => !BEHIND_YOU.has(s.title));
  useEffect(() => {
    if (loading || loadingMore || refreshing || !hasMore || hasAhead) return;
    if (autoPages.current[role] >= MAX_AUTO_PAGES) return;
    autoPages.current[role] += 1;
    queueMicrotask(() => void loadMore());
  }, [loading, loadingMore, refreshing, hasMore, hasAhead, role, loadMore]);

  return (
    <ThemedView style={[styles.root, { backgroundColor: theme.background }]}>
      <StatusBar style="auto" />
      <SafeAreaView style={styles.root} edges={["top", "left", "right"]}>
        <EventsHeader
          title="My events"
          subtitle="Events you're going to or host"
          onBack={safeBack}
          actions={[
            {
              key: "tickets",
              icon: "ticket-outline",
              label: "My tickets",
              onPress: () => router.push("/(app)/events/tickets" as never),
            },
          ]}
        />

        {/* Role tabs — pill segmented control */}
        <View
          style={[styles.tabBar, { backgroundColor: theme.backgroundSelected }]}
          accessibilityRole="tablist"
        >
          {TABS.map((tab) => {
            const selected = role === tab.role;
            return (
              <Pressable
                key={tab.role}
                onPress={() => setRole(tab.role)}
                accessibilityRole="tab"
                accessibilityLabel={tab.accessibilityLabel}
                accessibilityState={{ selected }}
                style={[styles.tabBtn, selected && { backgroundColor: theme.background }]}
              >
                <ThemedText
                  style={[TextStyles.buttonSmall, styles.tabLabel]}
                  themeColor={selected ? "text" : "textSecondary"}
                >
                  {tab.label}
                </ThemedText>
              </Pressable>
            );
          })}
        </View>

        <SectionList
          testID="my-events-list"
          sections={sections}
          renderItem={({ item }) => (
            <EventCard item={item} onPress={openDetail} onToggleSave={toggleSave} />
          )}
          renderSectionHeader={({ section }) => (
            <ThemedText
              style={[TextStyles.overline, styles.sectionHeader]}
              themeColor="textSecondary"
              accessibilityRole="header"
            >
              {section.title}
            </ThemedText>
          )}
          stickySectionHeadersEnabled={false}
          keyExtractor={itemId}
          onEndReached={() => void loadMore()}
          onEndReachedThreshold={0.4}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={list.refresh} tintColor={theme.brand} />
          }
          ListEmptyComponent={
            loading ? (
              <EventsSkeleton />
            ) : list.error ? (
              <EventsError title="Couldn't load your events" message={list.error} onRetry={list.retry} />
            ) : (
              <EventsEmpty
                icon={role === "organized" ? "megaphone-outline" : "calendar-outline"}
                title={role === "organized" ? "You're not hosting any events" : "You're not going to any events yet"}
                message={
                  role === "organized"
                    ? "Events you create, or manage for a business account, show up here."
                    : "Say you're going or interested on an event and it will be kept here."
                }
                actionLabel={role === "organized" ? "Create an event" : "Browse events"}
                onAction={() => {
                  if (role === "organized") router.push("/(app)/events/create" as never);
                  else if (router.canGoBack()) router.back();
                  else router.replace("/(app)/events" as never);
                }}
              />
            )
          }
          ListFooterComponent={
            <EventsListFooter
              loadingMore={loadingMore}
              failed={list.moreError}
              onRetry={() => void loadMore()}
            />
          }
          showsVerticalScrollIndicator={false}
          contentContainerStyle={items.length === 0 ? styles.listEmpty : styles.list}
        />
      </SafeAreaView>
      <EventsBottomNav />
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  tabBar: {
    flexDirection: "row",
    marginHorizontal: Spacing.three,
    marginBottom: Spacing.one,
    padding: 4,
    borderRadius: BorderRadius.full,
  },
  tabBtn: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    minHeight: 40,
    paddingVertical: Spacing.two,
    borderRadius: BorderRadius.full,
  },
  tabLabel: { textAlign: "center" },
  list: { paddingBottom: Spacing.three },
  listEmpty: { flexGrow: 1 },
  sectionHeader: {
    textTransform: "uppercase",
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.three,
    paddingBottom: Spacing.two,
  },
});
