/**
 * BrowseScreen — concept "Shop" (Figma 7:474).
 * Route: /(app)/shop/browse
 * Search with a filters button, the Country and Community pickers, a row of category
 * chips and a two-column grid. Sort and condition live in the right drawer (which also
 * holds the category list and the shop menu: wishlist, orders, sell, inbox); whatever
 * sort or condition is applied there shows as small removable chips above the grid.
 * shop/(tabs)/_layout supplies the header, section switcher and app tab bar.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FlatList, RefreshControl, ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import { useRouter } from "expo-router";

import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { ErrorState } from "@/shared/components/error-state";
import { useSession } from "@/core/session/session-provider";
import { useTheme } from "@/hooks/use-theme";

import { Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import { FilterChipRow, RoundIconButton, SearchPill } from "@/shared/components/concept-kit";
import { useNavigationDrawers } from "@/core/navigation/drawer-context";
import { ChoiceChip } from "@/shared/components/social/choice-chip";
import { PrimaryButton } from "@/shared/components/primary-button";
import { createShopApi } from "../services/shop-api";
import { useMarket } from "../services/use-market";
import { ShopEmpty, ShopProductCard, ShopUnavailableState } from "../components/shop-ui";
import { isShopModuleUnavailable, shopActionErrorMessage } from "../utils/payment-labels";
import { MarketGate } from "../components/market-picker";
import { ShopLocationBar } from "../components/shop-location-bar";
import { BrowseSkeleton } from "../components/browse-skeleton";
import { useShopCommunity } from "../hooks/use-shop-community";
import { communityFilterParam } from "../utils/browse-community";
import { appliedFilters, type AppliedFilterKey } from "../utils/applied-filters";
import { countryInSentence } from "../utils/country-grammar";
import { browseEmptyCopy } from "../utils/browse-empty";
import { ShopRightDrawer } from "../components/shop-filter-drawers";
import { useFeatureRightDrawer } from "@/core/navigation/feature-right-drawer";
import type { Category, ProductCard } from "../types/shop-types";
import { SponsoredCard } from "@/features/ads/components/sponsored-card";
import { sponsoredRowKey, useSponsoredList } from "@/features/ads/hooks/use-sponsored-list";

type ProductPair = readonly ProductCard[];
/** Chip value for "no category". */
const ALL_CATEGORIES = "all";
const pairKey = (pair: ProductPair) => pair.map((p) => p.id).join("+");

/** Two products per grid row, so full-width ads can sit between rows. */
export function pairProducts(items: readonly ProductCard[]): ProductPair[] {
  const pairs: ProductPair[] = [];
  for (let i = 0; i < items.length; i += 2) pairs.push(items.slice(i, i + 2));
  return pairs;
}

export default function BrowseScreen() {
  const router = useRouter();
  const theme = useTheme();
  const { apiClient } = useSession();
  const api = useMemo(() => createShopApi(apiClient), [apiClient]);
  const {
    market, markets, selectMarket, loading: marketLoading, error: marketError, reload: reloadMarkets,
  } = useMarket();
  // Community picker: follows the country picker (the communities living in that country, the buyer's
  // home community by default); null = "All communities" (no filter).
  const { choices: communityChoices, selectedId: selectedCommunityId, selected: selectedCommunity, selectCommunity } =
    useShopCommunity(market?.countryId ?? null);
  const communityId = communityFilterParam(selectedCommunityId);
  const { width } = useWindowDimensions();
  const cardWidth = (width - Spacing.three * 2 - 12) / 2;
  const { openRight } = useNavigationDrawers();

  const [q, setQ] = useState("");
  const [submitted, setSubmitted] = useState("");
  const [categories, setCategories] = useState<Category[]>([]);
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [condition, setCondition] = useState<string | null>(null);
  const [sort, setSort] = useState("RELEVANCE");
  const [items, setItems] = useState<ProductCard[]>([]);
  const pairs = useMemo(() => pairProducts(items), [items]);
  const sponsored = useSponsoredList("MARKETPLACE_NATIVE", pairs, pairKey, {
    firstAfter: 2,
    every: 5,
  });
  // Shopping's feature drawer on Browse: category + sort + condition (one
  // draft) + shop menu. shop/_layout supplies the menu-only fallback.
  useFeatureRightDrawer(
    <ShopRightDrawer
      discovery={{
        categories,
        selection: { categoryId, sort, condition },
        onApply: (sel) => {
          setCategoryId(sel.categoryId);
          setSort(sel.sort);
          setCondition(sel.condition);
        },
      }}
    />,
  );

  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** The Shop module is off for the active community: show a calm state, not an error. */
  const [unavailable, setUnavailable] = useState(false);
  /** Id of the newest request; a response for an older one (outdated filters) is dropped. */
  const requestRef = useRef(0);
  const pagingRef = useRef(false);

  const load = useCallback(async (nextCursor?: string) => {
    if (!market) return;
    // One "next page" at a time, but a fresh search always goes ahead and supersedes whatever is in flight.
    if (nextCursor && pagingRef.current) return;
    const requestId = ++requestRef.current;
    pagingRef.current = nextCursor != null;
    try {
      const page = await api.search({
        marketCountryId: market.countryId, q: submitted || undefined,
        categoryId: categoryId ?? undefined,
        conditions: condition ? [condition] : undefined,
        sort: submitted ? sort : (sort === "RELEVANCE" ? "NEWEST" : sort),
        communityId,
      }, nextCursor, 20);
      if (requestId !== requestRef.current) return;
      setItems((current) => {
        if (!nextCursor) return page.items;
        const ids = new Set(current.map((i) => i.id));
        return [...current, ...page.items.filter((i) => !ids.has(i.id))];
      });
      setCursor(page.nextCursor);
      setError(null);
      setUnavailable(false);
    } catch (cause) {
      if (requestId !== requestRef.current) return;
      if (isShopModuleUnavailable(cause)) {
        setUnavailable(true);
        setError(null);
      } else {
        setError(shopActionErrorMessage(cause, "Search failed."));
      }
    } finally {
      if (requestId === requestRef.current) {
        pagingRef.current = false;
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [api, market, submitted, categoryId, condition, sort, communityId]);

  useEffect(() => {
    queueMicrotask(() => {
      if (!market) return;
      setItems([]);
      setCursor(null);
      setLoading(true);
      void load();
    });
  }, [market, load]);

  useEffect(() => {
    if (!market) return;
    api.categories().then(setCategories).catch(() => setCategories([]));
  }, [api, market]);

  const toggleFavourite = useCallback((product: ProductCard) => {
    setItems((current) => current.map((i) => i.id === product.id
        ? { ...i, favourited: !i.favourited } : i));
    (product.favourited ? api.unfavourite(product.id) : api.favourite(product.id)).catch(() => {});
  }, [api]);

  const heading = submitted
    ? `Results for “${submitted}”`
    : market
      ? `For sale in ${countryInSentence(market.countryName, market.iso2)}`
      : "For sale";
  const subheading = selectedCommunity ? `From shops linked to ${selectedCommunity.name}` : null;
  // The category shows as the selected chip in the category row, so only sort and condition get chips here.
  const applied = useMemo(
    () => appliedFilters({ categoryId: null, categories, condition, sort }),
    [categories, condition, sort],
  );
  const categoryOptions = useMemo(
    () => [{ value: ALL_CATEGORIES, label: "All" }, ...categories.map((c) => ({ value: c.id, label: c.name }))],
    [categories],
  );
  const removeFilter = useCallback((key: AppliedFilterKey) => {
    if (key === "category") setCategoryId(null);
    else if (key === "condition") setCondition(null);
    else setSort("RELEVANCE");
  }, []);

  const listHeader = useMemo(() => (
    <View>
      <View style={styles.searchRow}>
        <SearchPill
          placeholder="Search products and sellers"
          value={q}
          onChangeText={(text) => {
            setQ(text);
            if (!text) setSubmitted("");
          }}
          onSubmitEditing={() => setSubmitted(q.trim())}
          autoCapitalize="none"
          style={styles.flex}
        />
        <RoundIconButton
          icon="options-outline"
          label={applied.length > 0 ? `Filters, ${applied.length} applied` : "Filters"}
          badge={applied.length > 0}
          onPress={openRight}
        />
      </View>

      {market ? (
        <ShopLocationBar
          market={market}
          markets={markets}
          onSelectMarket={selectMarket}
          communities={communityChoices}
          selectedCommunityId={selectedCommunityId}
          onSelectCommunity={selectCommunity}
        />
      ) : null}

      {market && categories.length > 0 ? (
        <View style={styles.categories}>
          <FilterChipRow
            options={categoryOptions}
            value={categoryId ?? ALL_CATEGORIES}
            onChange={(value) => setCategoryId(value === ALL_CATEGORIES ? null : value)}
          />
        </View>
      ) : null}

      {applied.length > 0 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.chipRow}
          style={styles.chips}
          accessibilityLabel="Applied filters"
        >
          {applied.map((f) => (
            <ChoiceChip
              key={f.key}
              label={f.label}
              selected
              trailingIcon="close"
              accessibilityLabel={f.removeLabel}
              onPress={() => removeFilter(f.key)}
            />
          ))}
        </ScrollView>
      ) : null}

      {items.length > 0 ? (
        <View style={styles.headingBlock}>
          <ThemedText style={TextStyles.headline} accessibilityRole="header">{heading}</ThemedText>
          {subheading ? (
            <ThemedText style={TextStyles.caption} themeColor="textSecondary" numberOfLines={1}>
              {subheading}
            </ThemedText>
          ) : null}
        </View>
      ) : null}
    </View>
  ), [q, applied, openRight, market, markets, selectMarket, communityChoices, selectedCommunityId, selectCommunity, categories, categoryOptions, categoryId, items.length, heading, subheading, removeFilter]);

  return (
    <ThemedView style={styles.root}>
      {/* shop/(tabs)/_layout owns the header, safe area and app tab bar. */}
      <View style={styles.root}>
        {!market ? (
          <MarketGate loading={marketLoading} error={marketError} onRetry={() => void reloadMarkets()} />
        ) : (
        <FlatList
          data={sponsored.rows}
          keyExtractor={sponsoredRowKey}
          onViewableItemsChanged={sponsored.onViewableItemsChanged}
          viewabilityConfig={sponsored.viewabilityConfig}
          contentContainerStyle={styles.list}
          refreshControl={<RefreshControl refreshing={refreshing}
            onRefresh={() => { setRefreshing(true); void load(); }} tintColor={theme.brand} />}
          onEndReachedThreshold={0.5}
          onEndReached={() => { if (cursor) void load(cursor); }}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          ListHeaderComponent={listHeader}
          renderItem={({ item: row }) =>
            row.kind === "ad" ? (
              <SponsoredCard slot={row.slot} onPress={sponsored.open}
                style={{ marginHorizontal: Spacing.three, marginVertical: 0 }} />
            ) : (
              <View style={styles.pair}>
                {row.item.map((item) => (
                  <ShopProductCard key={item.id} product={item} width={cardWidth}
                    onPress={() => router.push(`/(app)/shop/product/${item.id}?market=${market.countryId}` as never)}
                    onFavourite={() => toggleFavourite(item)} />
                ))}
              </View>
            )
          }
          ListEmptyComponent={
            <View style={styles.emptyWrap}>
              {loading ? (
                <BrowseSkeleton cardWidth={cardWidth} />
              ) : unavailable ? (
                <ShopUnavailableState />
              ) : error ? (
                <ErrorState message={error} onRetry={() => void load()} />
              ) : (
                <BrowseEmpty
                  copy={browseEmptyCopy({
                    query: submitted,
                    communityName: selectedCommunity?.name,
                    filtered: applied.length > 0,
                    countryName: market?.countryName,
                    countryIso2: market?.iso2,
                  })}
                  onShowAllCommunities={() => selectCommunity(null)}
                />
              )}
            </View>
          }
        />
        )}
      </View>
    </ThemedView>
  );
}

function BrowseEmpty({
  copy,
  onShowAllCommunities,
}: {
  copy: ReturnType<typeof browseEmptyCopy>;
  onShowAllCommunities: () => void;
}) {
  return (
    <ShopEmpty
      icon={copy.icon}
      title={copy.title}
      message={copy.message}
      action={copy.showAllCommunities
        ? <PrimaryButton label="Show all communities" variant="secondary" onPress={onShowAllCommunities} />
        : undefined}
    />
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  searchRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingBottom: Spacing.two,
  },
  categories: { flexShrink: 0, paddingBottom: Spacing.two },
  chips: { flexGrow: 0, flexShrink: 0 },
  chipRow: { flexDirection: "row", alignItems: "center", gap: Spacing.two, paddingHorizontal: Spacing.three, paddingBottom: Spacing.two },
  list: { paddingBottom: Spacing.four, gap: Spacing.three },
  headingBlock: { paddingTop: Spacing.one, paddingHorizontal: Spacing.three, gap: 2 },
  pair: { flexDirection: "row", gap: 12, paddingHorizontal: Spacing.three },
  emptyWrap: { paddingHorizontal: Spacing.three },
});
