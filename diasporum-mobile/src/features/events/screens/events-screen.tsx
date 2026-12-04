/**
 * EventsScreen — event discovery (Figma "Events — Discovery").
 * Route: /(app)/events
 * Chips filter by community, this week, category and free tickets; the options
 * button opens the events drawer (more filters, saved, my events, tickets).
 * The soonest event leads as a large card, the rest are grouped by weekend.
 * Server-side search and filtering with cursor pagination.
 */

import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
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
import { useThemedStyles } from '@/hooks/use-themed-styles';
import type { ThemeTokens } from '@/constants/theme';
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import { useTheme } from "@/hooks/use-theme";
import { ApiError } from "@/core/api/api-error";
import type { EventCategory, EventItem } from "../types/event-types";
import { EventCard } from "../components/event-card";
import { eventExpired, weekendSlot, type WeekendSlot } from "../utils/event-time";
import { SponsoredCard } from "@/features/ads/components/sponsored-card";
import {
  sponsoredRowKey,
  useSponsoredList,
} from "@/features/ads/hooks/use-sponsored-list";
import { EventsEmpty, EventsSkeleton } from "../components/event-states";
import {
  activeFilterCount,
  EMPTY_FILTER_SELECTION,
  type DateFilter,
  type EventFilterSelection,
} from "../components/event-filter-drawer";
import { EventsRightDrawer } from "../components/events-right-drawer";
import { useNavigationDrawers } from "@/core/navigation/drawer-context";
import { useFeatureRightDrawer } from "@/core/navigation/feature-right-drawer";
import { AppTabBar } from "@/core/navigation/app-tab-bar";
import { ActionSheet } from "@/shared/components/social/action-sheet";
import { ChoiceChip } from "@/shared/components/social/choice-chip";

const eventKey = (item: EventItem) => item.event.id;

const SECTION_TITLE: Record<WeekendSlot, string> = {
  before: "Coming up",
  weekend: "This weekend",
  later: "Later",
};

const DATE_CHIP_LABEL: Record<Exclude<DateFilter, "ANY">, string> = {
  TODAY: "Today",
  WEEK: "This week",
  MONTH: "This month",
};

/** Viewer-relative date window — instant bounds for the server-side filter. */
function dateRange(f: DateFilter): { from?: string; to?: string } {
  if (f === "ANY") return {};
  const now = new Date();
  const end = new Date(now);
  if (f === "TODAY") {
    end.setHours(23, 59, 59, 999);
  } else if (f === "WEEK") {
    // Through the upcoming Sunday end-of-day.
    end.setDate(end.getDate() + ((7 - end.getDay()) % 7));
    end.setHours(23, 59, 59, 999);
  } else {
    end.setMonth(end.getMonth() + 1, 0);
    end.setHours(23, 59, 59, 999);
  }
  return { from: now.toISOString(), to: end.toISOString() };
}

export default function EventsScreen() {
  const s = useThemedStyles(createS);
  const theme = useTheme();
  const router = useRouter();
  const { apiClient, session } = useSession();
  const eventApi = React.useMemo(() => createEventApi(apiClient), [apiClient]);
  const communities = session?.access?.communities ?? [];

  const [communityId, setCommunityId] = useState<string | null>(null);
  const [communitySheet, setCommunitySheet] = useState(false);
  const [freeOnly, setFreeOnly] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [filters, setFilters] = useState<EventFilterSelection>(
    EMPTY_FILTER_SELECTION,
  );
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [categories, setCategories] = useState<EventCategory[]>([]);

  const [items, setItems] = useState<EventItem[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const loadingRef = useRef(false);

  useEffect(() => {
    eventApi
      .categories()
      .then((r) => setCategories(r.items))
      .catch(() => setCategories([]));
  }, [eventApi]);

  // Debounce search so typing does not fire a request per keystroke.
  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search.trim()), 400);
    return () => clearTimeout(t);
  }, [search]);

  // State updates live in promise continuations so the load effect never
  // sets state synchronously (react-hooks/set-state-in-effect).
  const loadPage = useCallback(
    (nextCursor?: string) => {
      if (loadingRef.current) return Promise.resolve();
      loadingRef.current = true;
      return Promise.resolve()
        .then(() => {
          if (nextCursor) setLoadingMore(true);
        })
        .then(() =>
          eventApi.discover(
            {
              communityId: communityId ?? undefined,
              scope: filters.scope === "ALL" ? undefined : filters.scope,
              mode: filters.mode === "ALL" ? undefined : filters.mode,
              categoryId: filters.categoryId ?? undefined,
              free: freeOnly || undefined,
              ...dateRange(filters.date),
              search: debouncedSearch || undefined,
            },
            nextCursor,
            20,
          ),
        )
        .then((page) => {
          setItems((prev) => {
            if (!nextCursor) return page.items;
            const seen = new Set(prev.map((i) => i.event.id));
            return [...prev, ...page.items.filter((i) => !seen.has(i.event.id))];
          });
          setCursor(page.nextCursor);
          setError(null);
        })
        .catch((e: unknown) => {
          setError(
            ApiError.isApiError(e) ? e.userMessage : "Failed to load events.",
          );
        })
        .finally(() => {
          loadingRef.current = false;
          setLoadingMore(false);
          setLoading(false);
          setRefreshing(false);
        });
    },
    [eventApi, filters, debouncedSearch, communityId, freeOnly],
  );

  // Show the skeleton again when the filters change — adjusted during
  // render instead of in the effect (set-state-in-effect).
  const filterKey = `${communityId ?? ""}|${freeOnly}|${filters.scope}|${filters.mode}|${filters.date}|${filters.categoryId ?? ""}|${debouncedSearch}`;
  const [prevFilterKey, setPrevFilterKey] = useState(filterKey);
  if (prevFilterKey !== filterKey) {
    setPrevFilterKey(filterKey);
    setLoading(true);
  }

  useEffect(() => {
    void loadPage();
  }, [loadPage]);

  const refresh = useCallback(() => {
    setRefreshing(true);
    void loadPage();
  }, [loadPage]);

  const loadMore = useCallback(() => {
    if (cursor && !loadingRef.current) void loadPage(cursor);
  }, [cursor, loadPage]);

  const openDetail = useCallback(
    (eventId: string) => router.push(`/(app)/events/${eventId}` as never),
    [router],
  );

  const filterCount = activeFilterCount(filters);
  const hasFilters =
    filterCount > 0 || debouncedSearch.length > 0 || communityId !== null || freeOnly;

  const toggleSave = useCallback(
    async (eventId: string, saved: boolean) => {
      // Optimistic flip — rolled back if the request fails.
      setItems((prev) =>
        prev.map((i) => (i.event.id === eventId ? { ...i, saved } : i)),
      );
      try {
        if (saved) await eventApi.saveEvent(eventId);
        else await eventApi.unsaveEvent(eventId);
      } catch {
        setItems((prev) =>
          prev.map((i) =>
            i.event.id === eventId ? { ...i, saved: !saved } : i,
          ),
        );
      }
    },
    [eventApi],
  );

  // Removable chips describing the applied filters.
  const chips = useMemo(() => {
    const list: { key: string; label: string; clear: () => void }[] = [];
    if (filters.scope !== "ALL") {
      list.push({
        key: "scope",
        label:
          filters.scope === "COMMUNITY" ? "My communities" : "Country-wide",
        clear: () => setFilters((f) => ({ ...f, scope: "ALL" })),
      });
    }
    if (filters.mode !== "ALL") {
      list.push({
        key: "mode",
        label: filters.mode === "IN_PERSON" ? "In person" : "Online",
        clear: () => setFilters((f) => ({ ...f, mode: "ALL" })),
      });
    }
    if (filters.date === "TODAY" || filters.date === "MONTH") {
      list.push({
        key: "date",
        label: DATE_CHIP_LABEL[filters.date],
        clear: () => setFilters((f) => ({ ...f, date: "ANY" })),
      });
    }
    return list;
  }, [filters]);

  // Expired events never appear in discovery — the API filters them too,
  // this is the render-side guard.
  const visibleItems = useMemo(
    () => items.filter((i) => !eventExpired(i.event)),
    [items],
  );

  // The soonest event leads; section titles sit above the first event of each
  // stretch of the (start-ordered) list.
  const layout = useMemo(() => {
    const map = new Map<string, { title?: string; featured?: boolean }>();
    let slot: WeekendSlot | null = null;
    visibleItems.forEach((item, index) => {
      if (index === 0) {
        map.set(item.event.id, { title: "Next up", featured: true });
        return;
      }
      const next = weekendSlot(item.event.startsAt);
      if (next !== slot) {
        slot = next;
        map.set(item.event.id, { title: SECTION_TITLE[next] });
      }
    });
    return map;
  }, [visibleItems]);

  const sponsored = useSponsoredList("EVENTS_NATIVE", visibleItems, eventKey);

  // Events' feature drawer on Discover: navigation + the discovery filters
  // (bound to this screen). events/_layout supplies the navigation-only
  // fallback for every other Events screen.
  const { openRight } = useNavigationDrawers();
  useFeatureRightDrawer(
    <EventsRightDrawer
      discovery={{ selection: filters, categories, onApply: setFilters }}
    />,
  );

  const communityName = communities.find((c) => c.communityId === communityId)?.communityName;

  const renderEvent = (item: EventItem) => {
    const place = layout.get(item.event.id);
    return (
      <View>
        {place?.title ? (
          <ThemedText style={s.sectionTitle} accessibilityRole="header">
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

  return (
    <ThemedView style={[s.root, { backgroundColor: theme.background }]}>
      <StatusBar style="auto" />
      <SafeAreaView style={s.safeArea} edges={["top", "left", "right"]}>
        <View style={s.topBar}>
          <ThemedText style={TextStyles.largeTitle} accessibilityRole="header">
            Events
          </ThemedText>
          <View style={s.topActions}>
            <Pressable
              onPress={() => {
                setSearchOpen((o) => {
                  if (o) setSearch("");
                  return !o;
                });
              }}
              accessibilityRole="button"
              accessibilityLabel={searchOpen ? "Close search" : "Search events"}
              style={s.iconBtn}
            >
              <Ionicons name={searchOpen ? "close" : "search-outline"} size={22} color={theme.text} />
            </Pressable>
            <Pressable
              onPress={openRight}
              accessibilityRole="button"
              accessibilityLabel="Filters and events menu"
              style={s.iconBtn}
            >
              <Ionicons name="options-outline" size={22} color={theme.text} />
            </Pressable>
          </View>
        </View>

        {searchOpen && (
          <View
            style={[
              s.searchBar,
              { backgroundColor: theme.surface, borderColor: theme.borderDefault },
            ]}
          >
            <Ionicons name="search" size={17} color={theme.textSecondary} />
            <TextInput
              style={[s.searchInput, { color: theme.text }]}
              placeholder="Search events…"
              placeholderTextColor={theme.textSecondary}
              value={search}
              onChangeText={setSearch}
              autoFocus
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="search"
            />
            {search.length > 0 && (
              <Pressable onPress={() => setSearch("")} hitSlop={8} accessibilityLabel="Clear search">
                <Ionicons name="close-circle" size={16} color={theme.textSecondary} />
              </Pressable>
            )}
          </View>
        )}

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={s.chipRow}
          style={s.chipsScroll}
        >
          <ChoiceChip
            label={communityName ?? "All communities"}
            icon="people-outline"
            trailingIcon="chevron-down"
            selected={false}
            accessibilityLabel={`Community: ${communityName ?? "All communities"}`}
            onPress={() => setCommunitySheet(true)}
          />
          <ChoiceChip
            label="This week"
            selected={filters.date === "WEEK"}
            onPress={() =>
              setFilters((f) => ({ ...f, date: f.date === "WEEK" ? "ANY" : "WEEK" }))
            }
          />
          {chips.map((chip) => (
            <ChoiceChip
              key={chip.key}
              label={chip.label}
              selected
              trailingIcon="close"
              accessibilityLabel={`Remove ${chip.label} filter`}
              onPress={chip.clear}
            />
          ))}
          {categories.map((cat) => (
            <ChoiceChip
              key={cat.id}
              label={cat.displayName}
              selected={filters.categoryId === cat.id}
              onPress={() =>
                setFilters((f) => ({
                  ...f,
                  categoryId: f.categoryId === cat.id ? null : cat.id,
                }))
              }
            />
          ))}
          <ChoiceChip label="Free" selected={freeOnly} onPress={() => setFreeOnly((v) => !v)} />
        </ScrollView>

        <FlatList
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
          onEndReached={loadMore}
          onEndReachedThreshold={0.4}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={theme.brand} />
          }
          ListHeaderComponent={
            loading && !refreshing ? (
              <EventsSkeleton />
            ) : error && !refreshing ? (
              <View style={s.errorRow}>
                <ThemedText style={s.errorText} themeColor="textSecondary">
                  {error}
                </ThemedText>
                <Pressable
                  onPress={() => void loadPage()}
                  accessibilityRole="button"
                  accessibilityLabel="Retry loading events"
                >
                  <ThemedText style={s.retryText}>Retry</ThemedText>
                </Pressable>
              </View>
            ) : undefined
          }
          ListEmptyComponent={
            !loading && !error ? (
              <EventsEmpty
                filtered={hasFilters}
                actionLabel={hasFilters ? undefined : "Create an event"}
                onAction={
                  hasFilters ? undefined : () => router.push("/(app)/events/create" as never)
                }
              />
            ) : undefined
          }
          ListFooterComponent={
            loadingMore ? (
              <View style={s.footer}>
                <ThemedText style={s.footerText} themeColor="textSecondary">
                  Loading more…
                </ThemedText>
              </View>
            ) : undefined
          }
          showsVerticalScrollIndicator={false}
          contentContainerStyle={
            visibleItems.length === 0 ? { flexGrow: 1 } : { paddingBottom: Spacing.three }
          }
        />
      </SafeAreaView>

      <AppTabBar active="discover" />

      <ActionSheet
        visible={communitySheet}
        onClose={() => setCommunitySheet(false)}
        title="Show events from"
        groups={[
          [
            { key: "all", label: "All communities", onPress: () => setCommunityId(null) },
            ...communities.map((c) => ({
              key: c.communityId,
              label: c.communityName,
              onPress: () => setCommunityId(c.communityId),
            })),
          ],
        ]}
      />
    </ThemedView>
  );
}

const createS = (theme: ThemeTokens) => StyleSheet.create({
  root: { flex: 1 },
  safeArea: { flex: 1 },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    height: 56,
    paddingLeft: Spacing.three,
    paddingRight: Spacing.two,
  },
  topActions: { flexDirection: "row", alignItems: "center" },
  iconBtn: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  searchBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    marginHorizontal: Spacing.three,
    marginBottom: Spacing.two,
    borderWidth: 1,
    borderRadius: BorderRadius.full,
    paddingHorizontal: Spacing.three,
    paddingVertical: 9,
  },
  searchInput: { flex: 1, fontSize: 15, padding: 0, margin: 0 },
  chipsScroll: { flexGrow: 0 },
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
  errorRow: {
    alignItems: "center",
    paddingTop: Spacing.five,
    gap: Spacing.two,
    paddingHorizontal: Spacing.four,
  },
  errorText: { fontSize: 14, textAlign: "center" },
  retryText: { color: theme.brand, fontWeight: "700", fontSize: 14 },
  footer: { alignItems: "center", paddingVertical: Spacing.three },
  footerText: { fontSize: 13 },
});
