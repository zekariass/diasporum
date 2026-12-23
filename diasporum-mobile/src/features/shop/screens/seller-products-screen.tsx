import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Image } from "expo-image";
import { FlatList, Pressable, RefreshControl, ScrollView, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { ThemedView } from "@/components/themed-view";
import { ThemedText } from "@/components/themed-text";
import { LoadingScreen } from "@/shared/components/loading-screen";
import { ErrorState } from "@/shared/components/error-state";
import { useSession } from "@/core/session/session-provider";
import { useTheme } from "@/hooks/use-theme";
import { createShopApi } from "../services/shop-api";
import { Chip, formatMoney, ShopEmpty, StatusPill } from "../components/shop-ui";
import type { SellerProductRow } from "../types/shop-types";
import { isPendingReview } from "../utils/moderation";
import { shopActionErrorMessage } from "../utils/payment-labels";
import { StaticColors } from '@/constants/theme';
import { appAlert } from "@/shared/components/alert-host";

// Mirrors ProductService.STATUSES (REMOVED is moderator-only and hidden by default).
const STATUS_FILTERS = [
  { key: "", label: "All" },
  { key: "PUBLISHED", label: "Live" },
  { key: "DRAFT", label: "Drafts" },
  { key: "PENDING_REVIEW", label: "In review" },
  { key: "PAUSED", label: "Paused" },
  { key: "OUT_OF_STOCK", label: "Out of stock" },
  { key: "REJECTED", label: "Rejected" },
  { key: "ARCHIVED", label: "Archived" },
] as const;

export default function SellerProductsScreen() {
  const { shopId } = useLocalSearchParams<{ shopId: string }>();
  const router = useRouter();
  const theme = useTheme();
  const { apiClient } = useSession();
  const api = useMemo(() => createShopApi(apiClient), [apiClient]);
  const [rows, setRows] = useState<SellerProductRow[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const loadingRef = useRef(false);
  const requestSeq = useRef(0);
  const [status, setStatus] = useState("");
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");

  // Debounce the search box into the query sent to the backend.
  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), 350);
    return () => clearTimeout(timer);
  }, [search]);

  const load = useCallback(async (nextCursor?: string) => {
    if (!shopId) {
      setLoading(false);
      return;
    }
    if (loadingRef.current && nextCursor) return;
    loadingRef.current = true;
    const seq = ++requestSeq.current;
    try {
      const page = await api.sellerProducts(shopId, {
        cursor: nextCursor ?? undefined, status: status || undefined, q: query || undefined,
      });
      if (seq !== requestSeq.current) return; // a newer filter/search superseded this request
      setRows((current) => {
        if (!nextCursor) return page.items;
        const ids = new Set(current.map((r) => r.id));
        return [...current, ...page.items.filter((r) => !ids.has(r.id))];
      });
      setCursor(page.nextCursor);
      setError(null);
    } catch (cause) {
      setError(shopActionErrorMessage(cause, "Could not load products."));
    } finally {
      loadingRef.current = false;
      setLoading(false);
      setRefreshing(false);
    }
  }, [api, shopId, status, query]);

  // Refetch on focus so edits made in the product editor show up.
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const changeStatus = useCallback(async (row: SellerProductRow, action: "publish" | "pause" | "archive") => {
    try {
      if (action === "publish") await api.publishProduct(shopId!, row.id);
      else if (action === "pause") await api.pauseProduct(shopId!, row.id);
      else await api.archiveProduct(shopId!, row.id);
      void load();
    } catch (cause) {
      appAlert("Could not update", shopActionErrorMessage(cause, "Try again."));
    }
  }, [api, shopId, load]);

  if (loading) return <LoadingScreen />;

  return (
    <ThemedView style={{ flex: 1 }}>
      <SafeAreaView style={{ flex: 1 }} edges={["top", "left", "right"]}>
        <View style={{ flexDirection: "row", alignItems: "center", padding: 16, gap: 12 }}>
          <Pressable onPress={() => router.back()} accessibilityLabel="Back">
            <Ionicons name="arrow-back" size={22} color={theme.text} />
          </Pressable>
          <ThemedText style={{ color: theme.text, fontSize: 20, fontWeight: "700", flex: 1 }}>Products</ThemedText>
          <Pressable
            onPress={() => router.push(`/(app)/shop/seller/product-editor?shopId=${shopId}` as never)}
            accessibilityLabel="New product"
            style={{ backgroundColor: theme.brand, borderRadius: 10, padding: 8 }}>
            <Ionicons name="add" size={20} color={StaticColors.white} />
          </Pressable>
        </View>
        <View style={{ paddingHorizontal: 16, gap: 10, paddingBottom: 6 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8, borderWidth: 1,
            borderColor: theme.border, borderRadius: 10, paddingHorizontal: 10 }}>
            <Ionicons name="search" size={16} color={theme.textMuted} />
            <TextInput value={search} onChangeText={setSearch} placeholder="Search your products"
              placeholderTextColor={theme.textMuted} returnKeyType="search" autoCorrect={false}
              style={{ flex: 1, paddingVertical: 9, color: theme.text }} />
            {search ? (
              <Pressable onPress={() => setSearch("")} accessibilityLabel="Clear search" hitSlop={8}>
                <Ionicons name="close-circle" size={16} color={theme.textMuted} />
              </Pressable>
            ) : null}
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
            {STATUS_FILTERS.map((f) => (
              <Chip key={f.key || "ALL"} label={f.label} selected={status === f.key}
                onPress={() => setStatus(f.key)} />
            ))}
          </ScrollView>
        </View>
        {error ? <ErrorState message={error} onRetry={() => { setLoading(true); void load(); }} /> : (
          <FlatList
            data={rows}
            keyExtractor={(r) => r.id}
            refreshControl={<RefreshControl refreshing={refreshing}
              onRefresh={() => { setRefreshing(true); void load(); }} tintColor={theme.brand} />}
            contentContainerStyle={{ padding: 16, gap: 10 }}
            onEndReachedThreshold={0.5}
            onEndReached={() => { if (cursor) void load(cursor); }}
            renderItem={({ item: row }) => (
              <View style={{ flexDirection: "row", gap: 12, alignItems: "center",
                backgroundColor: theme.backgroundElement, borderRadius: 12, padding: 10 }}>
                <Pressable
                  onPress={() => router.push(`/(app)/shop/seller/product-editor?shopId=${shopId}&productId=${row.id}` as never)}
                  style={{ flexDirection: "row", gap: 12, alignItems: "center", flex: 1 }}>
                  <Image transition={150} source={{ uri: row.imageUrl ?? undefined }}
                    style={{ width: 48, height: 60, borderRadius: 8,
                      backgroundColor: theme.backgroundSelected }} />
                  <View style={{ flex: 1, gap: 3 }}>
                    <ThemedText numberOfLines={1} type="smallBold" style={{ color: theme.text }}>
                      {row.name}
                    </ThemedText>
                    <ThemedText type="small" style={{ color: theme.textSecondary }}>
                      {row.price ? `${formatMoney(row.price)} · ` : ""}{row.stockAvailable} available
                      {row.stockOnHand !== row.stockAvailable ? ` (${row.stockOnHand} on hand)` : ""}
                    </ThemedText>
                    <StatusPill status={row.status} />
                    {isPendingReview(row.status) ? (
                      <ThemedText type="small" style={{ color: theme.warning }}>
                        In review — hidden until approved
                      </ThemedText>
                    ) : null}
                  </View>
                </Pressable>
                <Pressable
                  onPress={() => {
                    const actions = row.status === "PUBLISHED"
                      ? [{ label: "Pause", action: "pause" as const }, { label: "Archive", action: "archive" as const }]
                      : [{ label: "Publish", action: "publish" as const }, { label: "Archive", action: "archive" as const }];
                    appAlert(row.name, undefined, [
                      ...actions.map((a) => ({ text: a.label, onPress: () => void changeStatus(row, a.action) })),
                      { text: "Cancel", style: "cancel" as const },
                    ]);
                  }}
                  accessibilityLabel="More actions" hitSlop={8}>
                  <Ionicons name="ellipsis-vertical" size={18} color={theme.textSecondary} />
                </Pressable>
              </View>
            )}
            ListEmptyComponent={status || query
              ? <ShopEmpty icon="search-outline" title="No matching products"
                  message="Try a different status or search." />
              : <ShopEmpty icon="pricetags-outline" title="No products yet"
                  message="Add your first item to start selling." />}
          />
        )}
      </SafeAreaView>
    </ThemedView>
  );
}
