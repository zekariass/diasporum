/**
 * EventsScreen — event discovery hub.
 * Route: /(app)/events
 * Single Filters button opens a left drawer (date / format / visibility /
 * category); applied filters show as removable chips. Server-side search,
 * cursor pagination, links to Saved events, My events and event creation.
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
import { useTheme } from "@/hooks/use-theme";
import { ApiError } from "@/core/api/api-error";
import type { EventCategory, EventItem } from "../types/event-types";
import { EventCard } from "../components/event-card";
import { eventExpired } from "../utils/event-time";
import { SponsoredCard } from "@/features/ads/components/sponsored-card";
import {
  sponsoredRowKey,
  useSponsoredList,
} from "@/features/ads/hooks/use-sponsored-list";
import { EventsBottomNav } from "../components/events-bottom-nav";
import { EventsEmpty, EventsSkeleton } from "../components/event-states";
import {
  activeFilterCount,
  EMPTY_FILTER_SELECTION,
  type DateFilter,
  type EventFilterSelection,
} from "../components/event-filter-drawer";
import { EventsRightDrawer } from "../components/events-right-drawer";
import { useNavigationDrawers } from "@/core/navigation/drawer-context";
import { NavBackCluster } from "@/core/navigation/nav-drawer-button";
import { useFeatureRightDrawer } from "@/core/navigation/feature-right-drawer";
import { useActivity } from "@/features/notifications/hooks/use-activity";
import { useColorScheme } from "@/hooks/use-color-scheme";

const eventKey = (item: EventItem) => item.event.id;

// ─── Discovery tabs ──────────────────────────────────────────────────────────

type DiscoveryTab = "all" | "nearby" | "my";

const TABS: {
  key: DiscoveryTab;
  label: string;
  icon: React.ComponentProps<typeof Ionicons>["name"];
}[] = [
  { key: "all", label: "All Events", icon: "calendar-outline" },
  { key: "nearby", label: "Nearby", icon: "location-outline" },
  { key: "my", label: "My Events", icon: "ticket-outline" },
];

// ─── Category rail ────────────────────────────────────────────────────────────

const CATEGORY_ICONS: [string, React.ComponentProps<typeof Ionicons>["name"]][] =
  [
    ["cultural", "happy-outline"],
    ["culture", "happy-outline"],
    ["art", "color-palette-outline"],
    ["music", "musical-notes-outline"],
    ["festival", "happy-outline"],
    ["business", "briefcase-outline"],
    ["career", "briefcase-outline"],
    ["education", "school-outline"],
    ["learning", "school-outline"],
    ["networking", "people-outline"],
    ["social", "people-outline"],
    ["community", "people-outline"],
    ["sport", "football-outline"],
    ["fitness", "barbell-outline"],
    ["food", "restaurant-outline"],
    ["dining", "restaurant-outline"],
    ["faith", "book-outline"],
    ["religious", "book-outline"],
    ["health", "leaf-outline"],
    ["wellness", "leaf-outline"],
    ["tech", "laptop-outline"],
    ["charity", "heart-outline"],
    ["family", "home-outline"],
  ];

function categoryIcon(
  key: string,
): React.ComponentProps<typeof Ionicons>["name"] {
  const lower = key.toLowerCase();
  for (const [k, icon] of CATEGORY_ICONS) {
    if (lower.includes(k)) return icon;
  }
  return "pricetag-outline";
}

/** Soft pastel icon-tile pairs — lavender, blue, mint, pink, amber, cyan. */
const PASTELS_LIGHT = [
  { bg: "#EDE9FE", fg: "#7C3AED" },
  { bg: "#DBEAFE", fg: "#2563EB" },
  { bg: "#D1FAE5", fg: "#059669" },
  { bg: "#FCE7F3", fg: "#DB2777" },
  { bg: "#FEF3C7", fg: "#D97706" },
  { bg: "#CFFAFE", fg: "#0891B2" },
] as const;

const PASTELS_DARK = [
  { bg: "#2E1B6E", fg: "#A78BFA" },
  { bg: "#1E3A8A", fg: "#60A5FA" },
  { bg: "#14532D", fg: "#4ADE80" },
  { bg: "#831843", fg: "#F472B6" },
  { bg: "#78350F", fg: "#FCD34D" },
  { bg: "#164E63", fg: "#22D3EE" },
] as const;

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
  const { notificationsUnread } = useActivity();
  const colorScheme = useColorScheme();
  const pastels = colorScheme === "dark" ? PASTELS_DARK : PASTELS_LIGHT;

  // Closest place-like label available from the session's access context —
  // used as the `location` text filter on the Nearby tab (the API has no
  // geo-distance parameter; this is a server-side text match on
  // location_name).
  const nearbyLocation =
    session?.access?.communities.find(
      (c) => c.communityId === session.activeCommunityId,
    )?.communityName;

  const [activeTab, setActiveTab] = useState<DiscoveryTab>("all");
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
  // My Events uses page-numbered endpoints, so the shared `cursor` channel
  // carries an encoded page index there.
  const loadPage = useCallback(
    (nextCursor?: string) => {
      if (loadingRef.current) return Promise.resolve();
      loadingRef.current = true;
      return Promise.resolve()
        .then(() => {
          if (nextCursor) setLoadingMore(true);
        })
        .then(() => {
          if (activeTab === "my") {
            const page = nextCursor ? Number(nextCursor) : 0;
            return Promise.all([
              eventApi.myEvents("organized", page, 20),
              eventApi.myEvents("participating", page, 20),
            ]).then(([org, part]) => {
              const seen = new Set<string>();
              const merged: EventItem[] = [];
              for (const i of [...org.items, ...part.items]) {
                if (!seen.has(i.event.id)) {
                  seen.add(i.event.id);
                  merged.push(i);
                }
              }
              const hasMore =
                org.items.length === 20 || part.items.length === 20;
              return {
                items: merged,
                nextCursor: hasMore ? String(page + 1) : null,
              };
            });
          }
          return eventApi.discover(
            {
              scope: filters.scope === "ALL" ? undefined : filters.scope,
              mode: filters.mode === "ALL" ? undefined : filters.mode,
              categoryId: filters.categoryId ?? undefined,
              location:
                activeTab === "nearby" ? nearbyLocation : undefined,
              ...dateRange(filters.date),
              search: debouncedSearch || undefined,
            },
            nextCursor,
            20,
          );
        })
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
    [eventApi, filters, debouncedSearch, activeTab, nearbyLocation],
  );

  // Show the skeleton again when the filters change — adjusted during
  // render instead of in the effect (set-state-in-effect).
  const filterKey = `${activeTab}|${filters.scope}|${filters.mode}|${filters.date}|${filters.categoryId ?? ""}|${debouncedSearch}`;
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
  const hasFilters = filterCount > 0 || debouncedSearch.length > 0;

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
    if (filters.date !== "ANY") {
      list.push({
        key: "date",
        label: DATE_CHIP_LABEL[filters.date],
        clear: () => setFilters((f) => ({ ...f, date: "ANY" })),
      });
    }
    if (filters.categoryId) {
      list.push({
        key: "category",
        label:
          categories.find((c) => c.id === filters.categoryId)?.displayName ??
          "Category",
        clear: () => setFilters((f) => ({ ...f, categoryId: null })),
      });
    }
    return list;
  }, [filters, categories]);

  // Expired events never appear in discovery — the API filters them too,
  // this is the render-side guard (My Events keeps its history).
  const visibleItems = useMemo(
    () =>
      activeTab === "my"
        ? items
        : items.filter((i) => !eventExpired(i.event)),
    [items, activeTab],
  );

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

  return (
    <ThemedView style={[s.root, { backgroundColor: theme.backgroundElement }]}>
      <StatusBar style="auto" />
      <SafeAreaView style={s.safeArea} edges={["top", "left", "right"]}>
        {/* ── 1. Top nav row: menu + wordmark left, bell + search right ── */}
        <View style={s.topBar}>
          <View style={s.logoRow}>
            <NavBackCluster />
            <ThemedText style={s.wordmark}>Events</ThemedText>
          </View>
          <View style={s.topActions}>
            <Pressable
              onPress={() => router.push("/(app)/notifications" as never)}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={
                notificationsUnread > 0
                  ? `Notifications, ${notificationsUnread} unread`
                  : "Notifications"
              }
              style={s.iconBtn}
            >
              <Ionicons
                name="notifications-outline"
                size={22}
                color={theme.text}
              />
              {notificationsUnread > 0 && <View style={s.unreadDot} />}
            </Pressable>
            <Pressable
              onPress={() => {
                setSearchOpen((o) => {
                  if (o) setSearch("");
                  return !o;
                });
              }}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={searchOpen ? "Close search" : "Search events"}
              style={[
                s.iconBtn,
                searchOpen && { backgroundColor: theme.primarySurface },
              ]}
            >
              <Ionicons
                name={searchOpen ? "close" : "search"}
                size={21}
                color={searchOpen ? theme.primary : theme.text}
              />
            </Pressable>
          </View>
        </View>

        {/* ── 2. Collapsible search input ── */}
        {searchOpen && (
          <View
            style={[
              s.searchBar,
              {
                backgroundColor: theme.background,
                borderColor: theme.border,
              },
            ]}
          >
            <Ionicons
              name="search"
              size={17}
              color={theme.textSecondary}
            />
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
              <Pressable
                onPress={() => setSearch("")}
                hitSlop={8}
                accessibilityLabel="Clear search"
              >
                <Ionicons
                  name="close-circle"
                  size={16}
                  color={theme.textSecondary}
                />
              </Pressable>
            )}
          </View>
        )}

        {/* ── 3. Discovery tabs ── */}
        <View style={s.tabRow}>
          {TABS.map((tab) => {
            const active = activeTab === tab.key;
            return (
              <Pressable
                key={tab.key}
                onPress={() => {
                  setActiveTab(tab.key);
                  setSearch("");
                  if (tab.key === "my") setSearchOpen(false);
                }}
                accessibilityRole="tab"
                accessibilityLabel={tab.label}
                accessibilityState={{ selected: active }}
                style={[
                  s.tabBtn,
                  {
                    backgroundColor: active
                      ? theme.brand
                      : theme.background,
                    borderColor: active
                      ? theme.brand
                      : theme.backgroundSelected,
                  },
                ]}
              >
                <Ionicons
                  name={tab.icon}
                  size={15}
                  color={active ? theme.textOnBrand : theme.textSecondary}
                />
                <ThemedText
                  style={[
                    s.tabLabel,
                    {
                      color: active ? theme.textOnBrand : theme.text,
                      fontWeight: active ? "700" : "500",
                    },
                  ]}
                >
                  {tab.label}
                </ThemedText>
              </Pressable>
            );
          })}
        </View>

        {/* ── 5. Category rail (discovery only — the My Events endpoint has
             no category param) ── */}
        {activeTab !== "my" && (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={s.categoryRow}
            style={s.categoryScroll}
          >
            {/* "All" — grid icon */}
            <CategoryTile
              label="All"
              icon="grid-outline"
              selected={filters.categoryId === null}
              pastel={pastels[0]}
              theme={theme}
              onPress={() =>
                setFilters((f) => ({ ...f, categoryId: null }))
              }
            />
            {categories.map((cat, i) => (
              <CategoryTile
                key={cat.id}
                label={cat.displayName}
                icon={categoryIcon(cat.categoryKey)}
                selected={filters.categoryId === cat.id}
                pastel={pastels[(i + 1) % pastels.length]}
                theme={theme}
                onPress={() =>
                  setFilters((f) => ({
                    ...f,
                    categoryId: filters.categoryId === cat.id ? null : cat.id,
                  }))
                }
              />
            ))}
            {/* "More" opens the right drawer — full category list + filters */}
            <CategoryTile
              label="More"
              icon="ellipsis-horizontal"
              selected={false}
              pastel={pastels[0]}
              theme={theme}
              onPress={openRight}
            />
          </ScrollView>
        )}

        {/* Applied-filter chips */}
        {chips.length > 0 && (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={s.chipRow}
            style={s.chipsScroll}
          >
            {chips.map((chip) => (
              <Pressable
                key={chip.key}
                onPress={chip.clear}
                accessibilityRole="button"
                accessibilityLabel={`Remove ${chip.label} filter`}
                style={[s.chip, { backgroundColor: theme.brandSubtle }]}
              >
                <ThemedText style={[s.chipText, { color: theme.brand }]}>
                  {chip.label}
                </ThemedText>
                <Ionicons name="close" size={13} color={theme.brand} />
              </Pressable>
            ))}
            {chips.length > 1 && (
              <Pressable
                onPress={() => setFilters(EMPTY_FILTER_SELECTION)}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Clear all filters"
              >
                <ThemedText style={s.clearAll} themeColor="textSecondary">
                  Clear all
                </ThemedText>
              </Pressable>
            )}
          </ScrollView>
        )}

        {/* List */}
        <FlatList
          data={sponsored.rows}
          renderItem={({ item: row }) =>
            row.kind === "ad" ? (
              <SponsoredCard slot={row.slot} onPress={sponsored.open} />
            ) : (
              <EventCard
                item={row.item}
                onPress={openDetail}
                onToggleSave={toggleSave}
              />
            )
          }
          keyExtractor={sponsoredRowKey}
          onViewableItemsChanged={sponsored.onViewableItemsChanged}
          viewabilityConfig={sponsored.viewabilityConfig}
          onEndReached={loadMore}
          onEndReachedThreshold={0.4}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={refresh}
              tintColor={theme.brand}
            />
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
                filtered={hasFilters || activeTab === "nearby"}
                title={
                  activeTab === "my"
                    ? "No events yet"
                    : activeTab === "nearby"
                      ? "No nearby events"
                      : undefined
                }
                message={
                  activeTab === "my"
                    ? "Events you create or register for will appear here."
                    : activeTab === "nearby"
                      ? "Nothing listed near your community yet — try browsing all events."
                      : undefined
                }
                actionLabel={
                  hasFilters
                    ? undefined
                    : activeTab === "nearby"
                      ? "Browse all events"
                      : "Create an event"
                }
                onAction={
                  hasFilters
                    ? undefined
                    : activeTab === "nearby"
                      ? () => setActiveTab("all")
                      : () => router.push("/(app)/events/create" as never)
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
            visibleItems.length === 0
              ? { flexGrow: 1 }
              : { paddingBottom: Spacing.three }
          }
        />
      </SafeAreaView>

      <EventsBottomNav active="discover" />

    </ThemedView>
  );
}

/** Vertical category tile — pastel icon circle with the label underneath. */
function CategoryTile({
  label,
  icon,
  selected,
  pastel,
  theme,
  onPress,
}: {
  label: string;
  icon: React.ComponentProps<typeof Ionicons>["name"];
  selected: boolean;
  pastel: { bg: string; fg: string };
  theme: ReturnType<typeof useTheme>;
  onPress: () => void;
}) {
  const s = useThemedStyles(createS);
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      style={s.catTile}
    >
      <View
        style={[
          s.catCircle,
          {
            backgroundColor: selected ? theme.brand : pastel.bg,
          },
        ]}
      >
        <Ionicons
          name={icon}
          size={20}
          color={selected ? theme.textOnBrand : pastel.fg}
        />
      </View>
      <ThemedText
        style={[
          s.catLabel,
          {
            color: selected ? theme.primary : theme.textSecondary,
            fontWeight: selected ? "700" : "500",
          },
        ]}
        numberOfLines={1}
      >
        {label}
      </ThemedText>
    </Pressable>
  );
}

const createS = (theme: ThemeTokens) => StyleSheet.create({
  root: { flex: 1 },
  safeArea: { flex: 1 },

  // 1. top nav row
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.two,
    paddingBottom: Spacing.one,
  },
  logoRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  wordmark: {
    fontSize: 20,
    fontWeight: "800",
    letterSpacing: -0.3,
  },
  topActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.three,
  },
  iconBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
  },
  unreadDot: {
    position: "absolute",
    top: 6,
    right: 7,
    width: 9,
    height: 9,
    borderRadius: 5,
    backgroundColor: theme.danger,
    borderWidth: 1.5,
    borderColor: theme.textOnBrand,
  },

  // 2. collapsible search
  searchBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    marginHorizontal: Spacing.three,
    marginTop: Spacing.one,
    marginBottom: Spacing.two,
    borderWidth: 1,
    borderRadius: BorderRadius.full,
    paddingHorizontal: Spacing.three,
    paddingVertical: 9,
  },
  searchInput: { flex: 1, fontSize: 15, padding: 0, margin: 0 },

  // 3. discovery tabs
  tabRow: {
    flexDirection: "row",
    paddingHorizontal: Spacing.three,
    paddingBottom: Spacing.three,
    gap: Spacing.two,
  },
  tabBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderRadius: BorderRadius.full,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  tabLabel: { fontSize: 14, lineHeight: 18 },

  // 5. category rail
  categoryScroll: { flexGrow: 0, marginBottom: Spacing.two },
  categoryRow: {
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.half,
    paddingBottom: Spacing.four,
    gap: Spacing.four,
  },
  catTile: { alignItems: "center", gap: 6, minWidth: 60 },
  catCircle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: "center",
    justifyContent: "center",
  },
  catLabel: {
    fontSize: 12,
    lineHeight: 18,
    textAlign: "center",
    paddingBottom: 2,
  },
  chipsScroll: { flexGrow: 0, marginBottom: Spacing.two },
  chipRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
  },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    borderRadius: BorderRadius.full,
    paddingHorizontal: 11,
    paddingVertical: 7,
  },
  chipText: { fontSize: 12, fontWeight: "700" },
  clearAll: { fontSize: 12, fontWeight: "700" },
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
