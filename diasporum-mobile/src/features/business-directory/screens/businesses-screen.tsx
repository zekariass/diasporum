import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";

import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { NavBackButton } from "@/core/navigation/nav-drawer-button";
import { AppTabBar } from "@/core/navigation/app-tab-bar";
import { useSession } from "@/core/session/session-provider";
import { useTheme } from "@/hooks/use-theme";
import { Sheet } from "@/shared/components/sheet";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { BusinessCard } from "../components/business-card";
import { DirectoryMenuSheet } from "../components/directory-menu-sheet";
import { DiscoveryFiltersSheet } from "../components/discovery-filters-sheet";
import { LocationSheet } from "../components/location-sheet";
import {
  DirectoryChip,
  EmptyState,
  ErrorView,
  IconButton,
  ListFooterLoader,
  Notice,
  SearchBar,
  SkeletonCards,
  useBrandFill,
} from "../components/directory-ui";
import { createDirectoryApi } from "../services/directory-api";
import type { Business, BusinessCategory } from "../types/directory-types";
import {
  EMPTY_DISCOVERY,
  activeFilterCount,
  sortLabel,
  toDiscoveryFilters,
  type DiscoveryFilterState,
  type DiscoverySort,
} from "../utils/directory-discovery";
import { directoryErrorMessage } from "../utils/directory-errors";
import {
  getDeviceLocation,
  getDeviceLocationQuietly,
  locationFailureMessage,
} from "../utils/directory-location";

const PAGE_SIZE = 20;
const LOCATE_WAIT_MS = 1200;

interface LocationNotice {
  message: string;
  /** Permission was refused — offer a shortcut to the system settings. */
  denied: boolean;
}

export default function BusinessesScreen() {
  const theme = useTheme();
  // On narrow phones the labelled "Your business" pill squeezes the title to
  // "Busin…"; there it collapses to its icon (the label stays for VoiceOver).
  const compactOwner = useWindowDimensions().width < 400;
  const brandFill = useBrandFill();
  const router = useRouter();
  const { apiClient, session } = useSession();
  const api = useMemo(() => createDirectoryApi(apiClient), [apiClient]);
  const countryId = session?.profile?.currentCountryId ?? undefined;
  const activeCommunityId = session?.activeCommunityId ?? undefined;

  const [categories, setCategories] = useState<BusinessCategory[]>([]);
  const [applied, setApplied] = useState<DiscoveryFilterState>(EMPTY_DISCOVERY);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [items, setItems] = useState<Business[]>([]);
  const [totalCount, setTotalCount] = useState<number | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  /** Query whose results (or error) are on screen; differs while loading. */
  const [resultKey, setResultKey] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pageError, setPageError] = useState<string | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [locationOpen, setLocationOpen] = useState(false);
  const [sortOpen, setSortOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  /** Ambient location lookup finished (or gave up) — the first fetch waits for it. */
  const [locateSettled, setLocateSettled] = useState(false);
  const [locationNotice, setLocationNotice] = useState<LocationNotice | null>(null);
  /** Sort chosen before a location existed — applied once the user supplies one. */
  const [sortIntent, setSortIntent] = useState<DiscoverySort | null>(null);

  /**
   * Every first-page request takes a new sequence number; a response is only
   * applied while its number is still current, so filter/search changes made
   * during a load are never dropped and an older response can never
   * overwrite a newer one. Pages for an outdated query are discarded too.
   */
  const sequenceRef = useRef(0);
  const cursorRef = useRef<string | null>(null);
  const pagingRef = useRef(false);
  const locatingRef = useRef(false);
  /** One-shot ambient fix: distance labels come free once coords are sent. */
  const autoLocateRef = useRef(false);

  useEffect(() => {
    if (autoLocateRef.current) return;
    autoLocateRef.current = true;
    // Waiting briefly for the fix avoids a second fetch (and a list reflow) a
    // moment after the first; a slow fix still applies whenever it arrives.
    const settleTimer = setTimeout(() => setLocateSettled(true), LOCATE_WAIT_MS);
    void (async () => {
      const result = await getDeviceLocationQuietly(4);
      clearTimeout(settleTimer);
      if (!result.ok) {
        setLocateSettled(true);
        return;
      }
      // Never override a location the user picked while the fix was in flight.
      setApplied((previous) =>
        previous.origin
          ? previous
          : {
              ...previous,
              origin: {
                latitude: result.latitude,
                longitude: result.longitude,
                source: "device",
              },
            },
      );
      setLocateSettled(true);
    })();
  }, []);

  useEffect(() => {
    let active = true;
    api
      .categories(countryId)
      .then((result) => {
        if (active) setCategories(result.items.filter((category) => category.active));
      })
      .catch(() => {
        if (active) setCategories([]);
      });
    return () => {
      active = false;
    };
  }, [api, countryId]);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search.trim()), 350);
    return () => clearTimeout(timer);
  }, [search]);

  const filters = useMemo(
    () =>
      toDiscoveryFilters(applied, {
        countryId,
        activeCommunityId,
        search: debouncedSearch,
      }),
    [activeCommunityId, applied, countryId, debouncedSearch],
  );
  const filtersKey = useMemo(() => JSON.stringify(filters), [filters]);
  const loading = resultKey !== filtersKey;

  /** "Show N Businesses" preview for the filter sheet — same query, size 1. */
  const previewCount = useCallback(
    (state: DiscoveryFilterState) =>
      api
        .discover(
          toDiscoveryFilters(state, {
            countryId,
            activeCommunityId,
            search: debouncedSearch,
          }),
          undefined,
          1,
        )
        .then((page) => page.totalCount),
    [activeCommunityId, api, countryId, debouncedSearch],
  );

  /**
   * Loads the first page for the current filters. State is only written
   * after the response arrives (callers set refreshing/resultKey for
   * pull-to-refresh and retry).
   */
  const loadFirstPage = useCallback(
    (mode: "replace" | "refresh") => {
      const sequence = ++sequenceRef.current;
      pagingRef.current = false;
      const current = () => sequence === sequenceRef.current;
      return Promise.resolve()
        .then(() => api.discover(filters, undefined, PAGE_SIZE))
        .then((page) => {
          if (!current()) return;
          setItems(page.items);
          setTotalCount(page.totalCount);
          cursorRef.current = page.nextCursor;
          setCursor(page.nextCursor);
          setError(null);
        })
        .catch((cause: unknown) => {
          if (!current()) return;
          setError(directoryErrorMessage(cause, "We couldn't load businesses. Check your connection and try again."));
          // Results for different filters would be misleading; a failed pull
          // to refresh keeps what is already on screen.
          if (mode === "replace") {
            setItems([]);
            setTotalCount(null);
            cursorRef.current = null;
            setCursor(null);
          }
        })
        .finally(() => {
          if (!current()) return;
          setResultKey(filtersKey);
          setRefreshing(false);
          setLoadingMore(false);
          setPageError(null);
        });
    },
    [api, filters, filtersKey],
  );

  const refresh = useCallback(() => {
    setRefreshing(true);
    void loadFirstPage("refresh");
  }, [loadFirstPage]);

  const retry = useCallback(() => {
    setResultKey(null);
    void loadFirstPage("replace");
  }, [loadFirstPage]);

  useEffect(() => {
    if (!locateSettled) return;
    void loadFirstPage("replace");
  }, [loadFirstPage, locateSettled]);

  const loadMore = useCallback(async () => {
    const next = cursorRef.current;
    if (!next || pagingRef.current || loading || refreshing) return;
    pagingRef.current = true;
    const sequence = sequenceRef.current;
    setLoadingMore(true);
    setPageError(null);
    try {
      const page = await api.discover(filters, next, PAGE_SIZE);
      if (sequence !== sequenceRef.current) return;
      setItems((previous) => {
        const seen = new Set(previous.map((item) => item.id));
        return [...previous, ...page.items.filter((item) => !seen.has(item.id))];
      });
      setTotalCount(page.totalCount);
      cursorRef.current = page.nextCursor;
      setCursor(page.nextCursor);
    } catch (cause) {
      if (sequence !== sequenceRef.current) return;
      setPageError(directoryErrorMessage(cause, "We couldn't load more businesses."));
    } finally {
      if (sequence === sequenceRef.current) {
        pagingRef.current = false;
        setLoadingMore(false);
      }
    }
  }, [api, filters, loading, refreshing]);

  const patchApplied = useCallback(
    (value: Partial<DiscoveryFilterState>) =>
      setApplied((previous) => ({ ...previous, ...value })),
    [],
  );

  /** Save/unsave a card optimistically; failures restore the previous flag. */
  const toggleSave = useCallback(
    (business: Business) => {
      const saved = !business.saved;
      setItems((previous) =>
        previous.map((item) =>
          item.id === business.id ? { ...item, saved } : item,
        ),
      );
      const request = saved ? api.save(business.id) : api.unsave(business.id);
      request.catch(() =>
        setItems((previous) =>
          previous.map((item) =>
            item.id === business.id ? { ...item, saved: !saved } : item,
          ),
        ),
      );
    },
    [api],
  );

  const pickSort = useCallback(
    async (sort: DiscoverySort) => {
      setSortOpen(false);
      if (sort !== "distance") {
        patchApplied({ sort });
        return;
      }
      // Distance sorting needs an origin — reuse the near-me locate flow.
      if (applied.origin) {
        patchApplied({ sort });
        return;
      }
      if (locatingRef.current) return;
      locatingRef.current = true;
      const result = await getDeviceLocation(4);
      locatingRef.current = false;
      if (result.ok) {
        patchApplied({
          sort,
          origin: { latitude: result.latitude, longitude: result.longitude, source: "device" },
        });
        setLocationNotice(null);
      } else {
        // No fix — open the location picker carrying the pending sort intent
        // so a typed city or coordinates still land on the right sort.
        setSortIntent(sort);
        setLocationNotice({
          message: locationFailureMessage(result.reason),
          denied: result.reason === "denied",
        });
        setLocationOpen(true);
      }
    },
    [applied.origin, patchApplied],
  );

  const filterCount = activeFilterCount(applied);
  const hasCommunity = Boolean(activeCommunityId);

  const searching = Boolean(debouncedSearch);
  const narrowed = filterCount > 0 || searching;
  const clearAll = () => {
    setApplied({ ...EMPTY_DISCOVERY });
    setSearch("");
    setDebouncedSearch("");
  };

  const locationLabel = applied.city
    ? applied.city
    : applied.origin
      ? "Near you"
      : "Everywhere";

  const listEmpty = loading ? (
    <SkeletonCards count={4} />
  ) : error ? (
    <ErrorView title="Businesses didn't load" message={error} onRetry={retry} />
  ) : narrowed ? (
    <EmptyState
      icon="search-outline"
      title="No businesses match"
      hint={
        searching
          ? `Nothing found for “${debouncedSearch}”. Try another word, a wider distance or fewer filters.`
          : "Try a wider distance, another category or fewer filters."
      }
      actionLabel="Clear search and filters"
      actionIcon="close-circle-outline"
      onAction={clearAll}
    />
  ) : (
    <EmptyState
      title="No businesses here yet"
      hint="Published profiles from your country and communities will appear here. Own a business? Add it to the directory."
      actionLabel="Create a business profile"
      actionIcon="add"
      onAction={() => router.push("/(app)/businesses/create" as never)}
    />
  );

  return (
    <ThemedView style={styles.root}>
      <StatusBar style="auto" />
      <SafeAreaView style={styles.root} edges={["top", "left", "right"]}>
        <View style={styles.header}>
          <NavBackButton />
          <ThemedText style={styles.title} numberOfLines={1} accessibilityRole="header">
            Businesses
          </ThemedText>
          <IconButton
            icon="bookmark-outline"
            label="Saved businesses"
            onPress={() => router.push("/(app)/businesses/saved" as never)}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Your business"
            onPress={() => setMenuOpen(true)}
            style={({ pressed }) => [
              styles.ownerButton,
              compactOwner && styles.ownerButtonCompact,
              { backgroundColor: brandFill },
              pressed && styles.pressed,
            ]}
          >
            <Ionicons
              name="briefcase-outline"
              size={compactOwner ? 18 : 15}
              color={theme.textOnBrand}
            />
            {compactOwner ? null : (
              <ThemedText style={[styles.ownerButtonText, { color: theme.textOnBrand }]}>
                Your business
              </ThemedText>
            )}
          </Pressable>
        </View>

        <View style={styles.controls}>
          <View style={styles.searchRow}>
            <View style={styles.searchWrap}>
              <SearchBar
                value={search}
                onChange={setSearch}
                placeholder="Search businesses, services..."
                accessibilityLabel="Search businesses"
                onSubmit={() => setDebouncedSearch(search.trim())}
              />
            </View>
            <IconButton
              icon="options-outline"
              label="Filters"
              size={46}
              badge={filterCount}
              color={filterCount ? theme.textOnBrand : undefined}
              background={filterCount ? brandFill : undefined}
              onPress={() => setFiltersOpen(true)}
            />
          </View>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.categories}
            keyboardShouldPersistTaps="handled"
          >
            <DirectoryChip
              label="All"
              active={applied.categoryId === null}
              onPress={() => patchApplied({ categoryId: null })}
            />
            {categories.map((category) => (
              <DirectoryChip
                key={category.id}
                label={category.name}
                active={applied.categoryId === category.id}
                onPress={() =>
                  patchApplied({
                    categoryId: applied.categoryId === category.id ? null : category.id,
                  })
                }
              />
            ))}
          </ScrollView>

          <View style={styles.metaRow}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Location: ${locationLabel}`}
              onPress={() => {
                setLocationNotice(null);
                setLocationOpen(true);
              }}
              hitSlop={{ top: 8, bottom: 8, right: 8 }}
              style={({ pressed }) => [styles.metaButton, pressed && styles.pressed]}
            >
              <Ionicons name="location" size={15} color={theme.brand} />
              <ThemedText style={styles.locationText} numberOfLines={1}>
                {locationLabel}
              </ThemedText>
              <Ionicons name="chevron-down" size={14} color={theme.textMuted} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Sort: ${sortLabel(applied.sort)}`}
              onPress={() => setSortOpen(true)}
              hitSlop={{ top: 8, bottom: 8, left: 8 }}
              style={({ pressed }) => [styles.metaButton, pressed && styles.pressed]}
            >
              <ThemedText style={styles.sortText} themeColor="textSecondary">
                {sortLabel(applied.sort)}
              </ThemedText>
              <Ionicons name="chevron-down" size={14} color={theme.textMuted} />
            </Pressable>
          </View>
        </View>

        <FlatList
          data={items}
          keyExtractor={(item) => item.id}
          renderItem={({ item }) => (
            <BusinessCard
              business={item}
              onPress={() => router.push(`/(app)/businesses/${item.id}` as never)}
              onToggleSave={() => toggleSave(item)}
            />
          )}
          contentContainerStyle={styles.list}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={refresh}
              tintColor={theme.brand}
              colors={[theme.brand]}
            />
          }
          onEndReached={() => void loadMore()}
          onEndReachedThreshold={0.4}
          ListHeaderComponent={
            items.length > 0 ? (
              <View style={styles.listHeader}>
                {!loading && totalCount !== null ? (
                  <ThemedText
                    style={styles.countText}
                    themeColor="textMuted"
                    accessibilityLiveRegion="polite"
                  >
                    {`${totalCount} ${totalCount === 1 ? "business" : "businesses"}${
                      applied.origin ? " near you" : ""
                    }`}
                  </ThemedText>
                ) : null}
                {loading ? (
                  <View style={styles.updating} accessibilityLiveRegion="polite">
                    <ActivityIndicator size="small" color={theme.brand} />
                    <ThemedText type="small" themeColor="textSecondary">
                      Updating results…
                    </ThemedText>
                  </View>
                ) : null}
                {error && !loading ? (
                  <Notice
                    tone="error"
                    body={error}
                    actionLabel="Try again"
                    onAction={refresh}
                  />
                ) : null}
              </View>
            ) : undefined
          }
          ListEmptyComponent={listEmpty}
          ListFooterComponent={
            pageError ? (
              <View style={styles.pageError}>
                <ThemedText type="small" themeColor="textSecondary">
                  {pageError}
                </ThemedText>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Load more businesses"
                  onPress={() => void loadMore()}
                  style={({ pressed }) => [pressed && styles.pressed]}
                >
                  <ThemedText style={[styles.loadMoreText, { color: theme.brand }]}>
                    Load more
                  </ThemedText>
                </Pressable>
              </View>
            ) : (
              <ListFooterLoader visible={loadingMore && cursor !== null} />
            )
          }
        />
        <AppTabBar active="discover" />
      </SafeAreaView>

      {filtersOpen ? (
        <DiscoveryFiltersSheet
          applied={applied}
          categories={categories}
          hasCommunity={hasCommunity}
          preview={previewCount}
          onClose={() => setFiltersOpen(false)}
          onApply={(next) => {
            setApplied(next);
            setFiltersOpen(false);
          }}
        />
      ) : null}
      {locationOpen ? (
        <LocationSheet
          city={applied.city}
          origin={applied.origin}
          initialNotice={locationNotice?.message ?? null}
          initialDenied={locationNotice?.denied ?? false}
          onApply={({ city, origin }) => {
            patchApplied({
              city,
              origin,
              radiusKm: origin ? applied.radiusKm : null,
              sort: origin
                ? (sortIntent ?? applied.sort)
                : applied.sort === "distance"
                  ? "relevant"
                  : applied.sort,
            });
            setSortIntent(null);
            setLocationOpen(false);
          }}
          onClose={() => setLocationOpen(false)}
        />
      ) : null}
      {menuOpen ? (
        <DirectoryMenuSheet
          onClose={() => setMenuOpen(false)}
          onSelect={(route) => {
            setMenuOpen(false);
            router.push(route as never);
          }}
        />
      ) : null}
      {sortOpen ? (
        <SortSheet
          selected={applied.sort}
          onSelect={(sort) => void pickSort(sort)}
          onClose={() => setSortOpen(false)}
        />
      ) : null}
    </ThemedView>
  );
}

/** Sort options sheet: Most relevant / Newest / Nearest. */
function SortSheet({
  selected,
  onSelect,
  onClose,
}: {
  selected: DiscoverySort;
  onSelect: (sort: DiscoverySort) => void;
  onClose: () => void;
}) {
  const theme = useTheme();
  const options: { sort: DiscoverySort; icon: React.ComponentProps<typeof Ionicons>["name"] }[] = [
    { sort: "relevant", icon: "sparkles-outline" },
    { sort: "newest", icon: "time-outline" },
    { sort: "distance", icon: "navigate-outline" },
  ];
  return (
    <Sheet visible title="Sort businesses" onClose={onClose} closeSide="left">
      {options.map((option) => (
        <Pressable
          key={option.sort}
          accessibilityRole="button"
          accessibilityLabel={`Sort by ${sortLabel(option.sort)}`}
          accessibilityState={{ selected: selected === option.sort }}
          onPress={() => onSelect(option.sort)}
          style={({ pressed }) => [
            styles.sortRow,
            { borderColor: theme.border },
            selected === option.sort && {
              borderColor: theme.brand,
              backgroundColor: theme.brandSubtle,
            },
            pressed && styles.pressed,
          ]}
        >
          <Ionicons
            name={option.icon}
            size={18}
            color={selected === option.sort ? theme.brand : theme.textSecondary}
          />
          <ThemedText
            style={[
              styles.sortRowText,
              selected === option.sort && { color: theme.brand },
            ]}
          >
            {sortLabel(option.sort)}
          </ThemedText>
          {selected === option.sort ? (
            <Ionicons name="checkmark" size={18} color={theme.brand} />
          ) : null}
        </Pressable>
      ))}
    </Sheet>
  );
}

const GUTTER = Spacing.three;

const styles = StyleSheet.create({
  root: { flex: 1 },
  pressed: { opacity: 0.85 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    paddingHorizontal: GUTTER,
    paddingTop: Spacing.two,
    paddingBottom: Spacing.three,
  },
  title: { flex: 1, fontSize: 22, lineHeight: 28, fontWeight: "800" },
  ownerButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: 40,
    borderRadius: BorderRadius.full,
    paddingHorizontal: Spacing.three,
  },
  ownerButtonCompact: { width: 40, paddingHorizontal: 0, justifyContent: "center" },
  ownerButtonText: { fontSize: 13, fontWeight: "700" },
  controls: { gap: Spacing.two + 2, paddingBottom: Spacing.one },
  searchRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    paddingHorizontal: GUTTER,
  },
  searchWrap: { flex: 1 },
  categories: { gap: Spacing.two, paddingHorizontal: GUTTER },
  metaRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: Spacing.two,
    paddingHorizontal: GUTTER,
  },
  metaButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    minHeight: 36,
    flexShrink: 1,
  },
  locationText: { flexShrink: 1, fontSize: 14, fontWeight: "700" },
  sortText: { fontSize: 13, fontWeight: "600" },
  countText: { fontSize: 13, lineHeight: 18 },
  list: {
    paddingHorizontal: GUTTER,
    paddingTop: Spacing.two,
    paddingBottom: Spacing.six,
    gap: Spacing.three,
    flexGrow: 1,
  },
  listHeader: { gap: Spacing.two },
  updating: { flexDirection: "row", alignItems: "center", gap: Spacing.two, justifyContent: "center" },
  pageError: { alignItems: "center", gap: Spacing.one, paddingVertical: Spacing.three },
  loadMoreText: { fontSize: 14, fontWeight: "700" },
  sortRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two + 2,
    borderWidth: 1,
    borderRadius: BorderRadius.md,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two + 4,
  },
  sortRowText: { flex: 1, fontSize: 15, fontWeight: "700" },
});
