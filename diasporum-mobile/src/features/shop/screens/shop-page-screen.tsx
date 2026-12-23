import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Image } from "expo-image";
import { FlatList, Pressable, useWindowDimensions, View } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { ThemedView } from "@/components/themed-view";
import { ThemedText } from "@/components/themed-text";
import { LoadingScreen } from "@/shared/components/loading-screen";
import { ErrorState } from "@/shared/components/error-state";
import { useSession } from "@/core/session/session-provider";
import { useTheme } from "@/hooks/use-theme";
import { createShopApi } from "../services/shop-api";
import { useResolvedMarketId } from "../services/use-market";
import { RatingStars, SegmentedTabs, SellerTypeBadge, ShopProductCard, ShopUnavailableState } from "../components/shop-ui";
import { isShopModuleUnavailable, shopActionErrorMessage } from "../utils/payment-labels";
import { shopOrdersNotice } from "../utils/availability";
import { ReviewList } from "../components/review-list";
import { ReportSheet } from "../components/report-sheet";
import { ShopCommunityChips } from "../components/shop-community-chips";
import type { ProductCard, ShopDetail } from "../types/shop-types";

const COVER_HEIGHT = 148;
const LOGO_SIZE = 64;

export default function ShopPageScreen() {
  const { id, market: marketParam } = useLocalSearchParams<{ id: string; market?: string }>();
  const router = useRouter();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { apiClient } = useSession();
  const api = useMemo(() => createShopApi(apiClient), [apiClient]);
  const { width } = useWindowDimensions();
  const cardWidth = (width - 44) / 2;
  // A link without ?market= falls back to the buyer's own market instead of waiting forever.
  const { marketId: market, loading: marketLoading, error: marketError, reload: reloadMarket } =
    useResolvedMarketId(marketParam);

  const [shop, setShop] = useState<ShopDetail | null>(null);
  const [items, setItems] = useState<ProductCard[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const loadingRef = useRef(false);
  const [tab, setTab] = useState<"items" | "reviews">("items");
  const [reporting, setReporting] = useState(false);
  const loadReviews = useCallback(
    (reviewCursor?: string) => api.shopReviews(id!, reviewCursor), [api, id]);

  const load = useCallback(async (nextCursor?: string) => {
    if (!id || !market || loadingRef.current) return;
    loadingRef.current = true;
    try {
      if (!nextCursor) setShop(await api.shop(id));
      const page = await api.shopProducts(id, market, { cursor: nextCursor ?? undefined });
      setItems((current) => {
        if (!nextCursor) return page.items;
        const ids = new Set(current.map((i) => i.id));
        return [...current, ...page.items.filter((i) => !ids.has(i.id))];
      });
      setCursor(page.nextCursor);
      setError(null);
      setUnavailable(false);
    } catch (cause) {
      if (isShopModuleUnavailable(cause)) {
        setUnavailable(true);
        setError(null);
      } else {
        setError(shopActionErrorMessage(cause, "Could not load this shop."));
      }
    } finally {
      loadingRef.current = false;
      setLoading(false);
    }
  }, [api, id, market]);

  useEffect(() => { queueMicrotask(() => { setLoading(true); void load(); }); }, [load]);

  if (!market) {
    if (marketLoading) return <LoadingScreen />;
    return (
      <ThemedView style={{ flex: 1 }}>
        <SafeAreaView style={{ flex: 1 }}>
          <ErrorState
            message={marketError ? "We couldn't work out which country to show this shop in. Try again." : "The shop isn't open in your country yet."}
            onRetry={() => void reloadMarket()} />
        </SafeAreaView>
      </ThemedView>
    );
  }
  if (loading) return <LoadingScreen />;
  if (unavailable) {
    return (
      <ThemedView style={{ flex: 1 }}>
        <SafeAreaView style={{ flex: 1 }}>
          <ShopUnavailableState />
        </SafeAreaView>
      </ThemedView>
    );
  }
  if (error || !shop) {
    return (
      <ThemedView style={{ flex: 1 }}>
        <SafeAreaView style={{ flex: 1 }}>
          <ErrorState message={error ?? "Shop not found"} onRetry={() => void load()} />
        </SafeAreaView>
      </ThemedView>
    );
  }

  return (
    <ThemedView style={{ flex: 1 }}>
      <SafeAreaView style={{ flex: 1 }} edges={["top", "left", "right"]}>
        <FlatList
          data={tab === "items" ? items : []}
          keyExtractor={(i) => i.id}
          numColumns={2}
          columnWrapperStyle={{ gap: 12 }}
          contentContainerStyle={{ paddingHorizontal: 16, rowGap: 14, paddingBottom: insets.bottom + 24 }}
          onEndReachedThreshold={0.5}
          onEndReached={() => { if (tab === "items" && cursor) void load(cursor); }}
          ListFooterComponent={tab === "reviews"
            ? <ReviewList title="Shop reviews" loadPage={loadReviews} showProduct /> : undefined}
          renderItem={({ item }) => (
            <ShopProductCard product={item} width={cardWidth}
              onPress={() => router.push(`/(app)/shop/product/${item.id}?market=${market}` as never)} />
          )}
          ListHeaderComponent={
            <View style={{ marginHorizontal: -16, marginBottom: 8 }}>
              {/* Cover banner */}
              <View style={{ height: COVER_HEIGHT, backgroundColor: theme.backgroundElement }}>
                {shop.coverUrl ? (
                  <Image transition={150} source={{ uri: shop.coverUrl }}
                    style={{ width: "100%", height: "100%" }} contentFit="cover" />
                ) : (
                  <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
                    <Ionicons name="storefront-outline" size={36} color={theme.textMuted} />
                  </View>
                )}
                <Pressable onPress={() => router.back()} accessibilityLabel="Back"
                  style={{ position: "absolute", top: 12, left: 16, width: 36, height: 36,
                    borderRadius: 18, backgroundColor: theme.background,
                    alignItems: "center", justifyContent: "center" }}>
                  <Ionicons name="arrow-back" size={20} color={theme.text} />
                </Pressable>
                <Pressable onPress={() => setReporting(true)} accessibilityLabel="Report shop"
                  style={{ position: "absolute", top: 12, right: 16, width: 36, height: 36,
                    borderRadius: 18, backgroundColor: theme.background,
                    alignItems: "center", justifyContent: "center" }}>
                  <Ionicons name="flag-outline" size={18} color={theme.text} />
                </Pressable>
              </View>

              <View style={{ paddingHorizontal: 16 }}>
                {/* Logo overlapping the cover */}
                <View style={{ flexDirection: "row", alignItems: "flex-end", marginTop: -LOGO_SIZE / 2, gap: 12 }}>
                  <View style={{ borderRadius: LOGO_SIZE / 2, borderWidth: 3,
                    borderColor: theme.background, overflow: "hidden",
                    backgroundColor: theme.backgroundElement }}>
                    {shop.badge.logoUrl ? (
                      <Image transition={150} source={{ uri: shop.badge.logoUrl }}
                        style={{ width: LOGO_SIZE, height: LOGO_SIZE }} />
                    ) : (
                      <View style={{ width: LOGO_SIZE, height: LOGO_SIZE,
                        alignItems: "center", justifyContent: "center" }}>
                        <Ionicons name="storefront" size={28} color={theme.brand} />
                      </View>
                    )}
                  </View>
                </View>

                {/* Identity block */}
                <View style={{ gap: 6, marginTop: 10 }}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <ThemedText style={{ color: theme.text, fontSize: 20, fontWeight: "700" }}>
                      {shop.badge.shopName}
                    </ThemedText>
                    <SellerTypeBadge
                      sellerType={shop.badge.sellerType}
                      verificationStatus={shop.badge.sellerVerificationStatus}
                    />
                  </View>
                  <RatingStars rating={shop.badge.ratingAverage} count={shop.badge.ratingCount} />
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                    <ThemedText type="small" style={{ color: theme.textSecondary }}>
                      {shop.productCount} items
                    </ThemedText>
                    {shop.badge.sellerCountryName ? (
                      <>
                        <ThemedText type="small" style={{ color: theme.textMuted }}>·</ThemedText>
                        <Ionicons name="location-outline" size={13} color={theme.textSecondary} />
                        <ThemedText type="small" style={{ color: theme.textSecondary }}>
                          {shop.badge.sellerCountryName}
                        </ThemedText>
                      </>
                    ) : null}
                  </View>
                  {shopOrdersNotice(shop) ? (
                    <View accessibilityRole="alert"
                      style={{ flexDirection: "row", alignItems: "center", gap: 8, padding: 12, borderRadius: 12,
                        backgroundColor: theme.warningSurface }}>
                      <Ionicons name="alert-circle-outline" size={18} color={theme.warning} />
                      <ThemedText type="small" style={{ color: theme.text, flex: 1 }}>
                        {shopOrdersNotice(shop)}
                      </ThemedText>
                    </View>
                  ) : null}
                  {shop.description ? (
                    <ThemedText style={{ color: theme.textSecondary, lineHeight: 20, marginTop: 2 }}>
                      {shop.description}
                    </ThemedText>
                  ) : null}
                  <ShopCommunityChips communities={shop.communities ?? []} />
                </View>

                {/* Message CTA */}
                <Pressable
                  onPress={() => router.push(`/(app)/shop/message?shopId=${id}` as never)}
                  accessibilityRole="button"
                  style={({ pressed }) => ({
                    flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8,
                    borderWidth: 1, borderColor: theme.brand, borderRadius: 12,
                    paddingVertical: 11, marginTop: 14, opacity: pressed ? 0.8 : 1,
                  })}>
                  <Ionicons name="chatbubble-ellipses-outline" size={17} color={theme.brand} />
                  <ThemedText type="smallBold" style={{ color: theme.brand }}>Message shop</ThemedText>
                </Pressable>

                <View style={{ marginTop: 16, marginHorizontal: -16 }}>
                  <SegmentedTabs
                    tabs={[{ key: "items", label: `Items (${shop.productCount})` },
                      { key: "reviews", label: `Reviews (${shop.badge.ratingCount})` }] as const}
                    active={tab}
                    onChange={setTab} />
                </View>
              </View>
            </View>
          }
        />
        <ReportSheet visible={reporting} title="Report this shop" onClose={() => setReporting(false)}
          onSubmit={(input) => api.reportShop(shop.badge.shopId, input)} />
      </SafeAreaView>
    </ThemedView>
  );
}
