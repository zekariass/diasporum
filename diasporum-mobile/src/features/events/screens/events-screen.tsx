/**
 * EventsScreen — event discovery (concept "04 · Events").
 * Route: /(app)/events
 * Title with the community picker as its subtitle, My events and the filters
 * menu; search; a segmented when / free control; then category chips. Audience,
 * format and the month window live in the events drawer and show as removable
 * chips beside the categories. The soonest event leads
 * as a large card and the rest are grouped by weekend. Server-side search and
 * filtering with cursor pagination; the list quietly refreshes when you come
 * back from an event so hearts and RSVPs are never stale.
 */

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { FlatList, RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { AppStatusBar } from "@/shared/components/app-status-bar";
import { useRouter } from "expo-router";

import { ThemedText } from "@/components/themed-text";
import { useSession } from "@/core/session/session-provider";
import { createEventApi } from "../services/event-api";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import { useTheme } from "@/hooks/use-theme";
import type { EventCategory, EventItem } from "../types/event-types";
import { EventCard } from "../components/event-card";
import { eventExpired, weekendSlot, type WeekendSlot } from "../utils/event-time";
import { SponsoredCard } from "@/features/ads/components/sponsored-card";
import { sponsoredRowKey, useSponsoredList } from "@/features/ads/hooks/use-sponsored-list";
import { EventsEmpty, EventsError, EventsListFooter, EventsSkeleton } from "../components/event-states";
import {
  activeFilterCount,
  EMPTY_FILTER_SELECTION,
  type EventFilterSelection,
} from "../components/event-filter-drawer";
import { EventsRightDrawer } from "../components/events-right-drawer";
import { EventCommunityBar } from "../components/event-community-bar";
import { useNavigationDrawers } from "@/core/navigation/drawer-context";
import { useFeatureRightDrawer } from "@/core/navigation/feature-right-drawer";
import { AppTabBar } from "@/core/navigation/app-tab-bar";
import { ChoiceChip } from "@/shared/components/social/choice-chip";
import { PrimaryButton } from "@/shared/components/primary-button";
import { usePagedList } from "../hooks/use-paged-list";
import { useEventSave, withSaved } from "../hooks/use-event-save";
import { useEventsCommunity } from "../hooks/use-events-community";
import {
  appliedFilterChips,
  dateWindow,
  discoverEmptyCopy,
  type AppliedFilterKey,
} from "../utils/event-discovery";
import { safeBackOrHome } from "@/core/navigation/safe-back";
import { RoundIconButton, SearchPill, SectionHeading } from "@/shared/components/concept-kit";
import { EventsQuickFilter } from "../components/events-quick-filter";

const eventKey = (item: EventItem) => item.event.id;
const itemId = (item: EventItem) => item.event.id;

const SECTION_TITLE: Record<WeekendSlot, string> = {
  before: "Coming up",
  weekend: "This weekend",
  later: "Later",
};

const PAGE_SIZE = 20;
const SEARCH_DEBOUNCE_MS = 400;

export default function EventsScreen() {
  const theme = useTheme();
  const router = useRouter();
  const { apiClient } = useSession();
  const eventApi = useMemo(() => createEventApi(apiClient), [apiClient]);
  const community = useEventsCommunity();
  const communityId = community.selectedId;

  const [freeOnly, setFreeOnly] = useState(false);
  const [filters, setFilters] = useState<EventFilterSelection>(EMPTY_FILTER_SELECTION);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [categories, setCategories] = useState<EventCategory[]>([]);

  useEffect(() => {
    let live = true;
    eventApi
      .categories()
      .then((r) => {
        if (live) setCategories(r.items);
      })
      .catch(() => {
        if (live) setCategories([]);
      });
    return () => {
      live = false;
    };
  }, [eventApi]);

  // Debounce search so typing does not fire a request per keystroke.
  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search.trim()), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [search]);

  const { scope, mode, date, categoryId } = filters;
  const fetchPage = useCallback(
    (cursor: string | null) =>
      eventApi
        .discover(
          {
            communityId: communityId ?? undefined,
            scope: scope === "ALL" ? undefined : scope,
            mode: mode === "ALL" ? undefined : mode,
            categoryId: categoryId ?? undefined,
            free: freeOnly || undefined,
            ...dateWindow(date),
            search: debouncedSearch || undefined,
          },
          cursor ?? undefined,
          PAGE_SIZE,
        )
        .then((page) => ({ items: page.items, next: page.nextCursor })),
    [eventApi, communityId, scope, mode, date, categoryId, freeOnly, debouncedSearch],
  );

  const list = usePagedList<EventItem>({
    fetchPage,
    getId: itemId,
    failureMessage: "We couldn't reach the server. Check your connection and try again.",
    enabled: community.ready,
  });

  const { updateItem } = list;
  const setSaved = useCallback(
    (eventId: string, saved: boolean) => updateItem(eventId, (row) => withSaved(row, saved)),
    [updateItem],
  );
  const toggleSave = useEventSave(eventApi, setSaved);

  const openDetail = useCallback(
    (eventId: string) => router.push(`/(app)/events/${eventId}` as never),
    [router],
  );

  const filterCount = activeFilterCount(filters) + (freeOnly ? 1 : 0);
  const applied = useMemo(() => appliedFilterChips(filters), [filters]);
  const removeApplied = useCallback((key: AppliedFilterKey) => {
    setFilters((f) => (key === "scope" ? { ...f, scope: "ALL" } : key === "mode" ? { ...f, mode: "ALL" } : { ...f, date: "ANY" }));
  }, []);
  const clearAll = useCallback(() => {
    setFilters(EMPTY_FILTER_SELECTION);
    setFreeOnly(false);
    setSearch("");
    setDebouncedSearch("");
  }, []);

  // Expired events never appear in discovery — the API filters them too,
  // this is the render-side guard.
  const visibleItems = useMemo(() => list.items.filter((i) => !eventExpired(i.event)), [list.items]);

  // The soonest event leads; section titles sit above the first event of each
  // stretch of the (start-ordered) list.
  const layout = useMemo(() => {
    const map = new Map<string, { title?: string; featured?: boolean }>();
    let slot: WeekendSlot | null = null;
    visibleItems.forEach((item, index) => {
      if (index === 0) {
        map.set(item.event.id, { title: debouncedSearch ? "Results" : "Next up", featured: true });
        return;
      }
      const next = weekendSlot(item.event.startsAt);
      if (next !== slot) {
        slot = next;
        map.set(item.event.id, { title: SECTION_TITLE[next] });
      }
    });
    return map;
  }, [visibleItems, debouncedSearch]);

  const sponsored = useSponsoredList("EVENTS_NATIVE", visibleItems, eventKey, { communityId });

  // Events' feature drawer on Discover: navigation + the discovery filters
  // (bound to this screen). events/_layout supplies the navigation-only
  // fallback for every other Events screen. Keyed by the applied filters so the
  // drawer's draft restarts from them whenever a chip changes them.
  const { openRight } = useNavigationDrawers();
  useFeatureRightDrawer(
    <EventsRightDrawer
      key={`${scope}|${mode}|${date}|${categoryId ?? ""}`}
      discovery={{ selection: filters, categories, onApply: setFilters }}
    />,
  );

  const emptyCopy = discoverEmptyCopy({
    query: debouncedSearch,
    communityName: community.selected?.name,
    filtered: filterCount > 0,
  });
  const narrowed = filterCount > 0 || debouncedSearch.length > 0;

  const renderEvent = (item: EventItem) => {
    const place = layout.get(item.event.id);
    return (
      <View>
        {place?.title ? <SectionHeading title={place.title} /> : null}
        <EventCard
          item={item}
          variant={place?.featured ? "hero" : "row"}
          onPress={openDetail}
          onToggleSave={toggleSave}
        />
      </View>
    );
  };

  const emptyState = list.loading || !community.ready ? (
    <EventsSkeleton />
  ) : list.error ? (
    <EventsError message={list.error} onRetry={list.retry} />
  ) : (
    <EventsEmpty
      icon={emptyCopy.icon}
      title={emptyCopy.title}
      message={emptyCopy.message}
      actionLabel={
        emptyCopy.showAllCommunities
          ? "Show all my communities"
          : emptyCopy.showClear
            ? "Clear filters"
            : "Create an event"
      }
      onAction={
        emptyCopy.showAllCommunities
          ? () => community.select(null)
          : emptyCopy.showClear
            ? clearAll
            : () => router.push("/(app)/events/create" as never)
      }
      secondaryLabel={emptyCopy.showAllCommunities && emptyCopy.showClear && narrowed ? "Clear filters" : undefined}
      onSecondary={emptyCopy.showAllCommunities && emptyCopy.showClear && narrowed ? clearAll : undefined}
    />
  );

  return (
    <View style={[styles.root, { backgroundColor: theme.surface }]}>
      <AppStatusBar />
      <SafeAreaView style={styles.root} edges={["top", "left", "right"]}>
        <View style={styles.header}>
          {/* Events is pushed from Discover: back returns there, as in Shop. */}
          <RoundIconButton variant="raised" icon="chevron-back" label="Go back" onPress={safeBackOrHome} />
          <View style={styles.headerText}>
            <ThemedText style={TextStyles.title} accessibilityRole="header" numberOfLines={1}>
              Events
            </ThemedText>
            <EventCommunityBar
              communities={community.choices}
              selectedId={community.selectedId}
              onSelect={community.select}
            />
          </View>
          <RoundIconButton
            variant="raised"
            icon="calendar-outline"
            label="My events"
            onPress={() => router.push("/(app)/events/my" as never)}
          />
          <View>
            <RoundIconButton
              variant="raised"
              icon="options-outline"
              label={filterCount > 0 ? `Filters and events menu, ${filterCount} applied` : "Filters and events menu"}
              onPress={openRight}
            />
            {filterCount > 0 ? (
              <View
                style={[styles.badge, { backgroundColor: theme.brand, borderColor: theme.surface }]}
                pointerEvents="none"
              >
                <ThemedText style={[TextStyles.badge, { color: theme.textOnBrand }]}>{filterCount}</ThemedText>
              </View>
            ) : null}
          </View>
        </View>

        <SearchPill
          placeholder="Search events"
          value={search}
          onChangeText={(v) => {
            setSearch(v);
            if (v === "") setDebouncedSearch("");
          }}
          onSubmitEditing={() => setDebouncedSearch(search.trim())}
          autoCapitalize="none"
          style={styles.search}
        />

        <EventsQuickFilter
          date={date}
          freeOnly={freeOnly}
          onDate={(d) => setFilters((f) => ({ ...f, date: d }))}
          onToggleFree={() => setFreeOnly((v) => !v)}
        />

        {applied.length > 0 || categories.length > 0 ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.chipRow}
            style={styles.chips}
            accessibilityLabel="More filters"
          >
            {applied.map((chip) => (
              <ChoiceChip
                key={chip.key}
                label={chip.label}
                selected
                trailingIcon="close"
                accessibilityLabel={chip.removeLabel}
                onPress={() => removeApplied(chip.key)}
              />
            ))}
            {categories.map((cat) => (
              <ChoiceChip
                key={cat.id}
                label={cat.displayName}
                selected={categoryId === cat.id}
                onPress={() =>
                  setFilters((f) => ({ ...f, categoryId: f.categoryId === cat.id ? null : cat.id }))
                }
              />
            ))}
          </ScrollView>
        ) : null}

        <FlatList
          testID="events-list"
          data={sponsored.rows}
          renderItem={({ item: row }) =>
            row.kind === "ad" ? (
              <SponsoredCard slot={row.slot} onPress={sponsored.open} />
            ) : (
              renderEvent(row.item)
            )
          }
          keyExtractor={sponsoredRowKey}
          onViewableItemsChanged={sponsored.onViewableItemsChanged}
          viewabilityConfig={sponsored.viewabilityConfig}
          onEndReached={() => void list.loadMore()}
          onEndReachedThreshold={0.4}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          refreshControl={
            <RefreshControl refreshing={list.refreshing} onRefresh={list.refresh} tintColor={theme.brand} />
          }
          ListHeaderComponent={
            list.error && visibleItems.length > 0 ? (
              <View style={[styles.banner, { backgroundColor: theme.dangerSubtle }]} accessibilityRole="alert">
                <ThemedText style={[TextStyles.secondary, styles.bannerText, { color: theme.danger }]}>
                  Couldn&apos;t refresh the list. What you see may be out of date.
                </ThemedText>
                <PrimaryButton label="Try again" variant="ghost" onPress={list.retry} style={styles.bannerButton} />
              </View>
            ) : undefined
          }
          ListEmptyComponent={emptyState}
          ListFooterComponent={
            <EventsListFooter
              loadingMore={list.loadingMore}
              failed={list.moreError}
              onRetry={() => void list.loadMore()}
            />
          }
          showsVerticalScrollIndicator={false}
          contentContainerStyle={visibleItems.length === 0 ? styles.listEmpty : styles.list}
        />
      </SafeAreaView>

      <AppTabBar active="discover" />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.two,
    paddingBottom: 12,
  },
  headerText: { flex: 1, minWidth: 0 },
  badge: {
    position: "absolute",
    top: -2,
    right: -2,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 2,
    paddingHorizontal: 3,
    alignItems: "center",
    justifyContent: "center",
  },
  search: { marginHorizontal: Spacing.three, marginBottom: 12 },
  chips: { flexGrow: 0, flexShrink: 0, marginTop: Spacing.two },
  chipRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingVertical: 4,
  },
  banner: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: Spacing.two,
    marginHorizontal: Spacing.three,
    marginTop: Spacing.two,
    paddingLeft: Spacing.three,
    borderRadius: BorderRadius.md,
  },
  bannerButton: { minHeight: 44, minWidth: 0, paddingVertical: Spacing.two, paddingHorizontal: Spacing.three },
  bannerText: { flexShrink: 1, paddingVertical: Spacing.two },
  list: { paddingBottom: Spacing.three },
  listEmpty: { flexGrow: 1 },
});
