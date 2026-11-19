import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FlatList, Pressable, RefreshControl, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { ThemedView } from "@/components/themed-view";
import { ThemedText } from "@/components/themed-text";
import { LoadingScreen } from "@/shared/components/loading-screen";
import { ErrorState } from "@/shared/components/error-state";
import { useSession } from "@/core/session/session-provider";
import { useTheme } from "@/hooks/use-theme";
import { ApiError } from "@/core/api/api-error";
import { createShopApi } from "../services/shop-api";
import { formatMoney, ShopEmpty, StatusPill } from "../components/shop-ui";
import { returnReasonLabel } from "../utils/returns";
import type { ReturnRequestView } from "../types/shop-types";

/** Buyer "My returns" — every return request across orders, newest first. */
export default function MyReturnsScreen() {
  const router = useRouter();
  const theme = useTheme();
  const { apiClient } = useSession();
  const api = useMemo(() => createShopApi(apiClient), [apiClient]);
  const [returns, setReturns] = useState<ReturnRequestView[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const loadingRef = useRef(false);

  const load = useCallback(async (nextCursor?: string) => {
    if (loadingRef.current) return;
    loadingRef.current = true;
    try {
      const page = await api.myReturns(nextCursor);
      setReturns((current) => {
        if (!nextCursor) return page.items;
        const ids = new Set(current.map((r) => r.id));
        return [...current, ...page.items.filter((r) => !ids.has(r.id))];
      });
      setCursor(page.nextCursor);
      setError(null);
    } catch (cause) {
      setError(ApiError.isApiError(cause) ? cause.userMessage : "Could not load your returns.");
    } finally {
      loadingRef.current = false;
      setLoading(false);
      setRefreshing(false);
    }
  }, [api]);

  useEffect(() => { queueMicrotask(() => void load()); }, [load]);

  if (loading) return <LoadingScreen />;

  return (
    <ThemedView style={{ flex: 1 }}>
      <SafeAreaView style={{ flex: 1 }} edges={["top", "left", "right"]}>
        <View style={{ flexDirection: "row", alignItems: "center", padding: 16, gap: 12 }}>
          <Pressable onPress={() => router.back()} accessibilityLabel="Back">
            <Ionicons name="arrow-back" size={22} color={theme.text} />
          </Pressable>
          <ThemedText style={{ color: theme.text, fontSize: 20, fontWeight: "700" }}>My returns</ThemedText>
        </View>
        {error ? (
          <ErrorState message={error} onRetry={() => { setLoading(true); void load(); }} />
        ) : (
          <FlatList
            data={returns}
            keyExtractor={(r) => r.id}
            refreshControl={<RefreshControl refreshing={refreshing}
              onRefresh={() => { setRefreshing(true); void load(); }} tintColor={theme.primary} />}
            contentContainerStyle={{ padding: 16, gap: 10 }}
            onEndReachedThreshold={0.5}
            onEndReached={() => { if (cursor) void load(cursor); }}
            renderItem={({ item: ret }) => {
              const refunded = ret.refunds.filter((r) => r.status === "SUCCEEDED");
              return (
                <Pressable onPress={() => router.push(`/(app)/shop/orders/${ret.orderId}` as never)}
                  accessibilityRole="button"
                  style={({ pressed }) => ({
                    backgroundColor: theme.backgroundElement, borderRadius: 14, padding: 14,
                    gap: 6, opacity: pressed ? 0.8 : 1,
                  })}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                    <ThemedText type="smallBold" style={{ color: theme.text, flex: 1 }} numberOfLines={1}>
                      {ret.shopName} · {ret.sellerOrderNumber}
                    </ThemedText>
                    <StatusPill status={ret.status} />
                  </View>
                  <ThemedText type="small" style={{ color: theme.textSecondary }}>
                    {returnReasonLabel(ret.reasonCode)} · {ret.requestedAt.slice(0, 10)}
                  </ThemedText>
                  <ThemedText type="small" style={{ color: theme.text }} numberOfLines={2}>
                    {ret.items.map((i) => `${i.quantity} × ${i.productName}`).join(", ")}
                  </ThemedText>
                  {ret.decisionReason ? (
                    <ThemedText type="small" style={{ color: theme.textSecondary }}>
                      Seller: {ret.decisionReason}
                    </ThemedText>
                  ) : null}
                  {refunded.length > 0 ? (
                    <ThemedText type="small" style={{ color: theme.success }}>
                      Refunded {refunded.map((r) => formatMoney(r.amount)).join(" + ")}
                    </ThemedText>
                  ) : null}
                </Pressable>
              );
            }}
            ListEmptyComponent={<ShopEmpty icon="return-down-back-outline" title="No returns"
              message="Return requests you make from an order will show up here." />}
          />
        )}
      </SafeAreaView>
    </ThemedView>
  );
}
