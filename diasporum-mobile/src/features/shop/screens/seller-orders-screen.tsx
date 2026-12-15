import React, { useCallback, useMemo, useRef, useState } from "react";
import { FlatList, Pressable, RefreshControl, ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { ThemedView } from "@/components/themed-view";
import { ThemedText } from "@/components/themed-text";
import { LoadingScreen } from "@/shared/components/loading-screen";
import { ErrorState } from "@/shared/components/error-state";
import { useSession } from "@/core/session/session-provider";
import { useTheme } from "@/hooks/use-theme";
import { ApiError } from "@/core/api/api-error";
import { createShopApi } from "../services/shop-api";
import { Chip, formatMoney, SellerShipBy, ShopEmpty, StatusPill } from "../components/shop-ui";
import { refundBadge } from "../utils/fulfilment";
import type { SellerOrderSummary } from "../types/shop-types";

// Mirrors SellerOrderService.FILTERS. PARTIALLY_REFUNDED / REFUNDED are still sent as `filter`, but the
// backend matches them against the order's refundStatus (the fulfilment status never carries them any more).
export const SELLER_ORDER_FILTERS = [
  { key: "ALL", label: "All" },
  { key: "PLACED", label: "New" },
  { key: "ACCEPTED", label: "Accepted" },
  { key: "PROCESSING", label: "Processing" },
  { key: "PARTIALLY_DISPATCHED", label: "Partly dispatched" },
  { key: "DISPATCHED", label: "Dispatched" },
  { key: "DELIVERED", label: "Delivered" },
  { key: "CANCEL_REQUESTED", label: "Cancel requested" },
  { key: "CANCELLED", label: "Cancelled" },
  { key: "RETURN_REQUESTED", label: "Return requested" },
  { key: "PARTIALLY_RETURNED", label: "Partly returned" },
  { key: "RETURNED", label: "Returned" },
  { key: "PARTIALLY_REFUNDED", label: "Partly refunded" },
  { key: "REFUNDED", label: "Refunded" },
] as const;

export default function SellerOrdersScreen() {
  const { shopId, filter: initialFilter } = useLocalSearchParams<{ shopId: string; filter?: string }>();
  const router = useRouter();
  const theme = useTheme();
  const { apiClient } = useSession();
  const api = useMemo(() => createShopApi(apiClient), [apiClient]);
  const [filter, setFilter] = useState<string>(
    SELLER_ORDER_FILTERS.some((f) => f.key === initialFilter) ? initialFilter! : "ALL");
  const [orders, setOrders] = useState<SellerOrderSummary[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const loadingRef = useRef(false);
  const requestSeq = useRef(0);

  const load = useCallback(async (nextCursor?: string) => {
    if (!shopId) {
      setLoading(false);
      setError("Missing shop.");
      return;
    }
    if (loadingRef.current && nextCursor) return;
    loadingRef.current = true;
    const seq = ++requestSeq.current;
    try {
      const page = await api.sellerOrders(shopId, filter, nextCursor);
      if (seq !== requestSeq.current) return; // superseded by a newer filter
      setOrders((current) => {
        if (!nextCursor) return page.items;
        const ids = new Set(current.map((o) => o.id));
        return [...current, ...page.items.filter((o) => !ids.has(o.id))];
      });
      setCursor(page.nextCursor);
      setError(null);
    } catch (cause) {
      setError(ApiError.isApiError(cause) ? cause.userMessage : "Could not load orders.");
    } finally {
      loadingRef.current = false;
      setLoading(false);
      setRefreshing(false);
    }
  }, [api, shopId, filter]);

  // Refetch on focus so actions taken in the order detail are reflected.
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  if (loading) return <LoadingScreen />;

  return (
    <ThemedView style={{ flex: 1 }}>
      <SafeAreaView style={{ flex: 1 }} edges={["top", "left", "right"]}>
        <View style={{ flexDirection: "row", alignItems: "center", padding: 16, gap: 12 }}>
          <Pressable onPress={() => router.back()} accessibilityLabel="Back">
            <Ionicons name="arrow-back" size={22} color={theme.text} />
          </Pressable>
          <ThemedText style={{ color: theme.text, fontSize: 20, fontWeight: "700" }}>Orders</ThemedText>
        </View>
        <View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 8, paddingHorizontal: 16, paddingBottom: 8 }}>
            {SELLER_ORDER_FILTERS.map((f) => (
              <Chip key={f.key} label={f.label} selected={filter === f.key}
                onPress={() => setFilter(f.key)} />
            ))}
          </ScrollView>
        </View>
        {error ? <ErrorState message={error} onRetry={() => { setLoading(true); void load(); }} /> : (
          <FlatList
            data={orders}
            keyExtractor={(o) => o.id}
            refreshControl={<RefreshControl refreshing={refreshing}
              onRefresh={() => { setRefreshing(true); void load(); }} tintColor={theme.primary} />}
            contentContainerStyle={{ padding: 16, gap: 10 }}
            onEndReachedThreshold={0.5}
            onEndReached={() => { if (cursor) void load(cursor); }}
            renderItem={({ item: o }) => (
              <Pressable
                onPress={() => router.push(`/(app)/shop/seller/order-detail?shopId=${shopId}&orderId=${o.id}` as never)}
                style={{ backgroundColor: theme.backgroundElement, borderRadius: 12, padding: 14, gap: 6 }}>
                <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                  <ThemedText type="smallBold" style={{ color: theme.text }}>
                    {o.sellerOrderNumber}
                  </ThemedText>
                  <View style={{ flexDirection: "row", gap: 6, alignItems: "center" }}>
                    {refundBadge(o.refundStatus) ? <StatusPill status={refundBadge(o.refundStatus)!} /> : null}
                    <StatusPill status={o.status} />
                  </View>
                </View>
                <ThemedText type="small" style={{ color: theme.textSecondary }}>
                  {o.itemCount} item{o.itemCount === 1 ? "" : "s"} · {o.customerDisplayName}
                </ThemedText>
                <SellerShipBy shipBy={o.shipBy} status={o.status} refundStatus={o.refundStatus} />
                <ThemedText style={{ color: theme.text }}>{formatMoney(o.total)}</ThemedText>
              </Pressable>
            )}
            ListEmptyComponent={filter === "ALL"
              ? <ShopEmpty icon="cube-outline" title="No orders yet"
                  message="Orders from buyers will appear here." />
              : <ShopEmpty icon="filter-outline" title="No orders here"
                  message="No orders match this filter." />}
          />
        )}
      </SafeAreaView>
    </ThemedView>
  );
}
