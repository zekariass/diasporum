import React, { useCallback, useMemo, useRef, useState } from "react";
import { FlatList, Pressable, RefreshControl, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { ThemedView } from "@/components/themed-view";
import { ThemedText } from "@/components/themed-text";
import { LoadingScreen } from "@/shared/components/loading-screen";
import { ErrorState } from "@/shared/components/error-state";
import { useSession } from "@/core/session/session-provider";
import { useTheme } from "@/hooks/use-theme";
import { createShopApi } from "../services/shop-api";
import { ShopEmpty } from "../components/shop-ui";
import { CaseSummaryCard } from "../components/case-card";
import { caseErrorMessage } from "../utils/cases";
import type { BuyerCaseView } from "../types/shop-types";

/** Buyer "My cases" — every problem reported to the marketplace, newest first. */
export default function MyCasesScreen() {
  const router = useRouter();
  const theme = useTheme();
  const { apiClient } = useSession();
  const api = useMemo(() => createShopApi(apiClient), [apiClient]);
  const [cases, setCases] = useState<BuyerCaseView[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const loadingRef = useRef(false);

  const load = useCallback(async (nextCursor?: string) => {
    if (loadingRef.current) return;
    loadingRef.current = true;
    try {
      const page = await api.myCases(nextCursor);
      setCases((current) => {
        if (!nextCursor) return page.items;
        const ids = new Set(current.map((c) => c.id));
        return [...current, ...page.items.filter((c) => !ids.has(c.id))];
      });
      setCursor(page.nextCursor);
      setError(null);
    } catch (cause) {
      setError(caseErrorMessage(cause, "Could not load your cases."));
    } finally {
      loadingRef.current = false;
      setLoading(false);
      setRefreshing(false);
    }
  }, [api]);

  // Refetch on focus so a withdrawal on the detail screen shows up here.
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  if (loading) return <LoadingScreen />;

  return (
    <ThemedView style={{ flex: 1 }}>
      <SafeAreaView style={{ flex: 1 }} edges={["top", "left", "right"]}>
        <View style={{ flexDirection: "row", alignItems: "center", padding: 16, gap: 12 }}>
          <Pressable onPress={() => router.back()} accessibilityLabel="Back">
            <Ionicons name="arrow-back" size={22} color={theme.text} />
          </Pressable>
          <ThemedText style={{ color: theme.text, fontSize: 20, fontWeight: "700" }}>My cases</ThemedText>
        </View>
        {error ? (
          <ErrorState message={error} onRetry={() => { setLoading(true); void load(); }} />
        ) : (
          <FlatList
            data={cases}
            keyExtractor={(c) => c.id}
            refreshControl={<RefreshControl refreshing={refreshing}
              onRefresh={() => { setRefreshing(true); void load(); }} tintColor={theme.primary} />}
            contentContainerStyle={{ padding: 16, gap: 10 }}
            onEndReachedThreshold={0.5}
            onEndReached={() => { if (cursor) void load(cursor); }}
            renderItem={({ item }) => (
              <View style={{ backgroundColor: theme.backgroundElement, borderRadius: 14, padding: 14 }}>
                <CaseSummaryCard item={item} perspective="buyer"
                  onPress={() => router.push(`/(app)/shop/cases/${item.id}` as never)} />
              </View>
            )}
            ListEmptyComponent={<ShopEmpty icon="shield-checkmark-outline" title="No cases"
              message="If something goes wrong with an order, use “Report a problem” on the order." />}
          />
        )}
      </SafeAreaView>
    </ThemedView>
  );
}
