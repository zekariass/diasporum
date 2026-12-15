/**
 * BrowseScreen — Figma "Shop — Discovery".
 * Route: /(app)/shop/browse
 * Large title with cart and menu, search, category chips and a two-column grid.
 * The menu opens the shop drawer (sort, condition, wishlist, orders, sell,
 * inbox); the app tab bar replaces the marketplace one on this screen.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, FlatList, Pressable, RefreshControl, ScrollView, StyleSheet, TextInput, useWindowDimensions, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { ErrorState } from "@/shared/components/error-state";
import { useSession } from "@/core/session/session-provider";
import { useTheme } from "@/hooks/use-theme";

import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import { ChoiceChip } from "@/shared/components/social/choice-chip";
import { createShopApi } from "../services/shop-api";
import { useMarket } from "../services/use-market";
import { useShopUnread } from "../hooks/use-shop-unread";
import { conditionLabel, ShopEmpty, ShopProductCard, ShopUnavailableState } from "../components/shop-ui";
import { isShopModuleUnavailable, shopActionErrorMessage } from "../utils/payment-labels";
import { MarketChip, MarketGate } from "../components/market-picker";
import { browseEmptyCopy } from "../utils/browse-empty";
import { ShopRightDrawer } from "../components/shop-filter-drawers";
import { communitySearchFilter } from "../utils/shop-communities";
import { useNavigationDrawers } from "@/core/navigation/drawer-context";
import { useFeatureRightDrawer } from "@/core/navigation/feature-right-drawer";
import { AppTabBar } from "@/core/navigation/app-tab-bar";
import type { Category, ProductCard } from "../types/shop-types";
import { SponsoredCard } from "@/features/ads/components/sponsored-card";
import { sponsoredRowKey, useSponsoredList } from "@/features/ads/hooks/use-sponsored-list";

type ProductPair = readonly ProductCard[];
const pairKey = (pair: ProductPair) => pair.map((p) => p.id).join("+");

const SORT_LABELS: Record<string, string> = {
  NEWEST: "Newest",
  POPULAR: "Popular",
  PRICE_ASC: "Price ↑",
  PRICE_DESC: "Price ↓",
};

/** Two products per grid row, so full-width ads can sit between rows. */
export function pairProducts(items: readonly ProductCard[]): ProductPair[] {
  const pairs: ProductPair[] = [];
  for (let i = 0; i < items.length; i += 2) pairs.push(items.slice(i, i + 2));
  return pairs;
}

export default function BrowseScreen() {
  const router = useRouter();
  const theme = useTheme();
  const { apiClient, session } = useSession();
  const api = useMemo(() => createShopApi(apiClient), [apiClient]);
  const {
    market, markets, selectMarket, loading: marketLoading, error: marketError, reload: reloadMarkets,
  } = useMarket();
  // "My community" discovery filter — the user's active community from the session.
  const activeCommunityId = session?.activeCommunityId ?? null;
  const [myCommunity, setMyCommunity] = useState(false);
  const communityId = communitySearchFilter(myCommunity, activeCommunityId);
  const { width } = useWindowDimensions();
  const cardWidth = (width - Spacing.three * 2 - 12) / 2;
  const searchRef = useRef<React.ComponentRef<typeof TextInput>>(null);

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
  const { openRight } = useNavigationDrawers();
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
  const unread = useShopUnread();
  const [cartCount, setCartCount] = useState(0);
  useFocusEffect(
    useCallback(() => {
      let live = true;
      api.cartCount()
        .then((r) => { if (live) setCartCount(r.count ?? 0); })
        .catch(() => {});
      return () => { live = false; };
    }, [api]),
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
    : myCommunity
      ? "From sellers in your community"
      : market
        ? `For sale in ${market.countryName}`
        : "For sale";

  return (
    <ThemedView style={styles.root}>
      <SafeAreaView style={styles.root} edges={["top", "left", "right"]}>
        <View style={styles.topBar}>
          <ThemedText style={TextStyles.largeTitle} accessibilityRole="header">Shop</ThemedText>
          <View style={styles.topActions}>
            <Pressable
              onPress={() => router.push("/(app)/shop/cart" as never)}
              accessibilityRole="button"
              accessibilityLabel={cartCount > 0 ? `Cart, ${cartCount} items` : "Cart"}
              style={styles.iconBtn}
            >
              <Ionicons name="cart-outline" size={22} color={theme.text} />
              {cartCount > 0 ? (
                <View style={[styles.badge, { backgroundColor: theme.brand }]}>
                  <ThemedText style={[TextStyles.badge, { color: theme.textOnBrand }]}>
                    {cartCount > 99 ? "99+" : cartCount}
                  </ThemedText>
                </View>
              ) : null}
            </Pressable>
            <Pressable
              onPress={openRight}
              accessibilityRole="button"
              accessibilityLabel={unread > 0 ? `Filters and shop menu, ${unread} unread messages` : "Filters and shop menu"}
              style={styles.iconBtn}
            >
              <Ionicons name="options-outline" size={22} color={theme.text} />
              {unread > 0 ? <View style={[styles.dot, { backgroundColor: theme.brand }]} /> : null}
            </Pressable>
          </View>
        </View>

        <Pressable
          onPress={() => searchRef.current?.focus()}
          accessible={false}
          style={[styles.search, { backgroundColor: theme.surface }]}
        >
          <Ionicons name="search-outline" size={18} color={theme.textSecondary} />
          <TextInput
            ref={searchRef}
            value={q}
            onChangeText={setQ}
            onSubmitEditing={() => setSubmitted(q.trim())}
            placeholder="Search products and sellers"
            placeholderTextColor={theme.textMuted}
            accessibilityLabel="Search products and sellers"
            returnKeyType="search"
            autoCapitalize="none"
            style={[styles.searchInput, { color: theme.text }]}
          />
          {q.length > 0 && (
            <Pressable
              onPress={() => { setQ(""); setSubmitted(""); }}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Clear search"
            >
              <Ionicons name="close-circle" size={18} color={theme.textMuted} />
            </Pressable>
          )}
        </Pressable>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          // The market chip's sheet renders inside this row, and touches follow the React tree:
          // with the default "never", a tap on a sheet row while its search keyboard is open
          // was taken by this ScrollView to close the keyboard and never reached the row.
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.chipRow}
          style={styles.chips}
        >
          {market ? <MarketChip market={market} markets={markets} onSelect={selectMarket} /> : null}
          <ChoiceChip label="All" selected={categoryId === null} onPress={() => setCategoryId(null)} />
          {activeCommunityId ? (
            <ChoiceChip
              label="My community"
              icon="people-outline"
              selected={myCommunity}
              accessibilityLabel="Only shops in my community"
              onPress={() => setMyCommunity((on) => !on)}
            />
          ) : null}
          {condition ? (
            <ChoiceChip
              label={conditionLabel(condition)}
              selected
              trailingIcon="close"
              accessibilityLabel={`Remove ${conditionLabel(condition)} filter`}
              onPress={() => setCondition(null)}
            />
          ) : null}
          {SORT_LABELS[sort] ? (
            <ChoiceChip
              label={SORT_LABELS[sort]}
              selected
              trailingIcon="close"
              accessibilityLabel={`Remove ${SORT_LABELS[sort]} sort`}
              onPress={() => setSort("RELEVANCE")}
            />
          ) : null}
          {categories.map((c) => (
            <ChoiceChip
              key={c.id}
              label={c.name}
              selected={categoryId === c.id}
              onPress={() => setCategoryId(categoryId === c.id ? null : c.id)}
            />
          ))}
        </ScrollView>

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
            onRefresh={() => { setRefreshing(true); void load(); }} tintColor={theme.primary} />}
          onEndReachedThreshold={0.5}
          onEndReached={() => { if (cursor) void load(cursor); }}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="none"
          ListHeaderComponent={
            items.length > 0 ? (
              <ThemedText style={styles.heading} accessibilityRole="header">{heading}</ThemedText>
            ) : undefined
          }
          renderItem={({ item: row }) =>
            row.kind === "ad" ? (
              <SponsoredCard slot={row.slot} onPress={sponsored.open}
                style={{ marginHorizontal: 0, marginVertical: 0 }} />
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
            loading ? (
              <ActivityIndicator color={theme.primary} style={styles.spinner} />
            ) : unavailable ? (
              <ShopUnavailableState />
            ) : error ? (
              <ErrorState message={error} onRetry={() => void load()} />
            ) : (
              <ShopEmpty {...browseEmptyCopy({
                query: submitted,
                communityOnly: Boolean(communityId),
                filtered: categoryId !== null || condition !== null,
                countryName: market?.countryName,
              })} />
            )
          }
        />
        )}
      </SafeAreaView>
      <AppTabBar active="discover" />
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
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
  dot: { position: "absolute", top: 10, right: 9, width: 8, height: 8, borderRadius: 4 },
  search: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    height: 40,
    marginHorizontal: Spacing.three,
    marginTop: 4,
    marginBottom: 12,
    paddingHorizontal: 12,
    borderRadius: BorderRadius.full,
  },
  searchInput: { flex: 1, padding: 0, ...TextStyles.body, lineHeight: 20 },
  chips: { flexGrow: 0, flexShrink: 0 },
  chipRow: { flexDirection: "row", alignItems: "center", gap: Spacing.two, paddingHorizontal: Spacing.three, paddingVertical: 4 },
  list: { paddingHorizontal: Spacing.three, paddingBottom: Spacing.four, gap: Spacing.three },
  heading: { ...TextStyles.headline, paddingTop: 20 },
  pair: { flexDirection: "row", gap: 12 },
  spinner: { marginTop: Spacing.five },
});
