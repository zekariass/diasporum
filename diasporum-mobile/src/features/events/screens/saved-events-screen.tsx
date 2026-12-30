/**
 * SavedEventsScreen — bookmarked events (page-based).
 * Route: /(app)/events/saved
 * What is still ahead comes first; ended or cancelled events sit below so a long
 * list does not open on stale ones. Un-saving removes the card at once and puts
 * it back if the request fails.
 */

import React, { useCallback, useMemo, useRef } from "react";
import { RefreshControl, SectionList, StyleSheet } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { AppStatusBar } from "@/shared/components/app-status-bar";
import { useRouter } from "expo-router";
import { safeBack } from "@/core/navigation/safe-back";

import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { useSession } from "@/core/session/session-provider";
import { createEventApi } from "../services/event-api";
import { Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import { useTheme } from "@/hooks/use-theme";
import type { EventItem } from "../types/event-types";
import { EventCard } from "../components/event-card";
import { EventsHeader } from "../components/events-header";
import { EventsBottomNav } from "../components/events-bottom-nav";
import { EventsEmpty, EventsError, EventsListFooter, EventsSkeleton } from "../components/event-states";
import { usePagedList } from "../hooks/use-paged-list";
import { useEventSave, withSaved } from "../hooks/use-event-save";
import { groupSavedEvents } from "../utils/event-groups";

const PAGE_SIZE = 20;
const itemId = (item: EventItem) => item.event.id;

export default function SavedEventsScreen() {
  const theme = useTheme();
  const router = useRouter();
  const { apiClient } = useSession();
  const eventApi = useMemo(() => createEventApi(apiClient), [apiClient]);

  // Pages are numbered; the server filters rows the viewer can no longer see
  // after it cuts the page, so a short page does not mean the last one — only
  // an empty page does.
  const fetchPage = useCallback(
    (cursor: string | null) => {
      const page = cursor ? Number(cursor) : 0;
      return eventApi
        .savedEvents(page, PAGE_SIZE)
        .then((r) => ({ items: r.items, next: r.items.length > 0 ? String(page + 1) : null }));
    },
    [eventApi],
  );
  const list = usePagedList<EventItem>({
    fetchPage,
    getId: itemId,
    failureMessage: "We couldn't load your saved events. Check your connection and try again.",
  });
  const { items, setItems, updateItem } = list;

  // A card un-saved here leaves the list; keep it (and its place) so a failed
  // request can put it back.
  const removed = useRef(new Map<string, { row: EventItem; index: number }>());
  const setSaved = useCallback(
    (eventId: string, saved: boolean) => {
      if (!saved) {
        const index = items.findIndex((i) => i.event.id === eventId);
        if (index >= 0) {
          removed.current.set(eventId, { row: items[index], index });
          setItems((current) => current.filter((i) => i.event.id !== eventId));
        }
        return;
      }
      const gone = removed.current.get(eventId);
      if (!gone) {
        updateItem(eventId, (row) => withSaved(row, true));
        return;
      }
      removed.current.delete(eventId);
      setItems((current) => {
        if (current.some((i) => i.event.id === eventId)) return current;
        const next = current.slice();
        next.splice(Math.min(gone.index, next.length), 0, withSaved(gone.row, true));
        return next;
      });
    },
    [items, setItems, updateItem],
  );
  const toggleSave = useEventSave(eventApi, setSaved);

  const openDetail = useCallback(
    (eventId: string) => router.push(`/(app)/events/${eventId}` as never),
    [router],
  );
  const sections = useMemo(() => groupSavedEvents(items), [items]);

  return (
    <ThemedView style={[styles.root, { backgroundColor: theme.background }]}>
      <AppStatusBar />
      <SafeAreaView style={styles.root} edges={["top", "left", "right"]}>
        <EventsHeader title="Saved" subtitle="Events you've saved for later" onBack={safeBack} />

        <SectionList
          testID="saved-list"
          sections={sections}
          renderItem={({ item }) => (
            <EventCard item={item} onPress={openDetail} onToggleSave={toggleSave} />
          )}
          renderSectionHeader={({ section }) =>
            sections.length > 1 ? (
              <ThemedText
                style={[TextStyles.overline, styles.sectionHeader]}
                themeColor="textSecondary"
                accessibilityRole="header"
              >
                {section.title}
              </ThemedText>
            ) : null
          }
          stickySectionHeadersEnabled={false}
          keyExtractor={itemId}
          onEndReached={() => void list.loadMore()}
          onEndReachedThreshold={0.4}
          refreshControl={
            <RefreshControl refreshing={list.refreshing} onRefresh={list.refresh} tintColor={theme.brand} />
          }
          ListEmptyComponent={
            list.loading ? (
              <EventsSkeleton />
            ) : list.error ? (
              <EventsError title="Couldn't load saved events" message={list.error} onRetry={list.retry} />
            ) : (
              <EventsEmpty
                icon="heart-outline"
                title="No saved events yet"
                message="Tap the heart on an event to keep it here, so you can find it again."
                actionLabel="Browse events"
                onAction={() => {
                  if (router.canGoBack()) router.back();
                  else router.replace("/(app)/events" as never);
                }}
              />
            )
          }
          ListFooterComponent={
            <EventsListFooter
              loadingMore={list.loadingMore}
              failed={list.moreError}
              onRetry={() => void list.loadMore()}
            />
          }
          showsVerticalScrollIndicator={false}
          contentContainerStyle={items.length === 0 ? styles.listEmpty : styles.list}
        />
      </SafeAreaView>
      <EventsBottomNav active="saved" />
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  list: { paddingBottom: Spacing.three },
  listEmpty: { flexGrow: 1 },
  sectionHeader: {
    textTransform: "uppercase",
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.three,
    paddingBottom: Spacing.two,
  },
});
