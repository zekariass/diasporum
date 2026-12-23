/**
 * EventsScreen — event discovery (Figma "Events — Discovery").
 * Route: /(app)/events
 * Large title with the menu button, search, the community picker and one row of
 * quick filters (when, free, category). Audience, format and the month window
 * live in the events drawer and show as removable chips. The soonest event leads
 * as a large card and the rest are grouped by weekend. Server-side search and
 * filtering with cursor pagination; the list quietly refreshes when you come
 * back from an event so hearts and RSVPs are never stale.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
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
  DATE_LABEL,
  discoverEmptyCopy,
  QUICK_DATES,
  type AppliedFilterKey,
} from "../utils/event-discovery";
import { NavBackButton } from "@/core/navigation/nav-drawer-button";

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
  const searchRef = useRef<React.ComponentRef<typeof TextInput>>(null);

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
        {place?.title ? (
          <ThemedText style={styles.sectionTitle} accessibilityRole="header">
            {place.title}
          </ThemedText>
        ) : null}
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
    <ThemedView style={[styles.root, { backgroundColor: theme.background }]}>
      <StatusBar style="auto" />
      <SafeAreaView style={styles.root} edges={["top", "left", "right"]}>
        <View style={styles.topBar}>
          {/* Events is pushed from Discover: back returns there, as in Shop. */}
          <View style={styles.titleCluster}>
            <NavBackButton background="transparent" />
            <ThemedText style={TextStyles.largeTitle} accessibilityRole="header">
              Events
            </ThemedText>
          </View>
          <Pressable
            onPress={openRight}
            accessibilityRole="button"
            accessibilityLabel={filterCount > 0 ? `Filters and events menu, ${filterCount} applied` : "Filters and events menu"}
            style={styles.iconBtn}
          >
            <Ionicons name="options-outline" size={22} color={theme.text} />
            {filterCount > 0 ? (
              <View style={[styles.badge, { backgroundColor: theme.brand }]}>
                <ThemedText style={[TextStyles.badge, { color: theme.textOnBrand }]}>{filterCount}</ThemedText>
              </View>
            ) : null}
          </Pressable>
        </View>

        <Pressable
          onPress={() => searchRef.current?.focus()}
          accessible={false}
          style={[styles.search, { backgroundColor: theme.surface }]}
        >
          <Ionicons name="search-outline" size={18} color={theme.textSecondary} />
          <TextInput
            ref={searchRef}
            style={[styles.searchInput, { color: theme.text }]}
            placeholder="Search events"
            placeholderTextColor={theme.textMuted}
            accessibilityLabel="Search events"
            value={search}
            onChangeText={setSearch}
            onSubmitEditing={() => setDebouncedSearch(search.trim())}
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="search"
          />
          {search.length > 0 ? (
            <Pressable
              onPress={() => {
                setSearch("");
                setDebouncedSearch("");
              }}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Clear search"
            >
              <Ionicons name="close-circle" size={18} color={theme.textMuted} />
            </Pressable>
          ) : null}
        </Pressable>

        <EventCommunityBar
          communities={community.choices}
          selectedId={community.selectedId}
          onSelect={community.select}
        />

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.chipRow}
          style={styles.chips}
          accessibilityLabel="Quick filters"
        >
          {QUICK_DATES.map((d) => (
            <ChoiceChip
              key={d}
              label={DATE_LABEL[d]}
              selected={date === d}
              onPress={() => setFilters((f) => ({ ...f, date: f.date === d ? "ANY" : d }))}
            />
          ))}
          <ChoiceChip label="Free" selected={freeOnly} onPress={() => setFreeOnly((v) => !v)} />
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
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  titleCluster: { flexDirection: "row", alignItems: "center", gap: Spacing.one },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    minHeight: 56,
    paddingLeft: Spacing.two,
    paddingRight: Spacing.two,
  },
  iconBtn: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  badge: {
    position: "absolute",
    top: 4,
    right: 2,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    paddingHorizontal: 3,
    alignItems: "center",
    justifyContent: "center",
  },
  search: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    minHeight: 40,
    marginHorizontal: Spacing.three,
    marginTop: 4,
    marginBottom: Spacing.two,
    paddingHorizontal: 12,
    borderRadius: BorderRadius.full,
  },
  searchInput: { flex: 1, padding: 0, ...TextStyles.body, lineHeight: 20 },
  chips: { flexGrow: 0, flexShrink: 0 },
  chipRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingVertical: 4,
  },
  sectionTitle: {
    ...TextStyles.headline,
    paddingHorizontal: Spacing.three,
    paddingTop: 20,
    paddingBottom: Spacing.two,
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
