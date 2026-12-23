import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Pressable, RefreshControl, ScrollView, View } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { ThemedView } from "@/components/themed-view";
import { ThemedText } from "@/components/themed-text";
import { LoadingScreen } from "@/shared/components/loading-screen";
import { ErrorState } from "@/shared/components/error-state";
import { PrimaryButton } from "@/shared/components/primary-button";
import { useSession } from "@/core/session/session-provider";
import { useTheme } from "@/hooks/use-theme";
import { createShopApi } from "../services/shop-api";
import { StatusPill } from "../components/shop-ui";
import { CaseDetailBody } from "../components/case-card";
import { canWithdrawCase, caseErrorMessage } from "../utils/cases";
import type { BuyerCaseView } from "../types/shop-types";
import { appAlert } from "@/shared/components/alert-host";

/** Buyer case detail — statement, seller response, outcome; withdraw while open. */
export default function CaseDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { apiClient } = useSession();
  const api = useMemo(() => createShopApi(apiClient), [apiClient]);
  const [item, setItem] = useState<BuyerCaseView | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [withdrawing, setWithdrawing] = useState(false);

  const load = useCallback(async () => {
    if (!id) {
      setLoading(false);
      return;
    }
    try {
      setItem(await api.myCase(id));
      setError(null);
    } catch (cause) {
      setError(caseErrorMessage(cause, "Could not load this case."));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [api, id]);

  useEffect(() => { queueMicrotask(() => void load()); }, [load]);

  const withdraw = () => {
    if (!item) return;
    appAlert("Withdraw case", "Close this case without a refund? You can't reopen it.", [
      { text: "Keep case", style: "cancel" },
      { text: "Withdraw", style: "destructive", onPress: async () => {
        setWithdrawing(true);
        try {
          setItem(await api.withdrawCase(item.id));
        } catch (cause) {
          appAlert("Could not withdraw", caseErrorMessage(cause));
          void load();
        } finally {
          setWithdrawing(false);
        }
      } },
    ]);
  };

  if (loading) return <LoadingScreen />;
  if (error || !item) {
    return (
      <ThemedView style={{ flex: 1 }}>
        <SafeAreaView style={{ flex: 1 }}>
          <ErrorState message={error ?? "Case not found"}
            onRetry={() => { setLoading(true); void load(); }} />
        </SafeAreaView>
      </ThemedView>
    );
  }

  return (
    <ThemedView style={{ flex: 1 }}>
      <SafeAreaView style={{ flex: 1 }} edges={["top", "left", "right"]}>
        <View style={{ flexDirection: "row", alignItems: "center", padding: 16, gap: 12 }}>
          <Pressable onPress={() => router.back()} accessibilityLabel="Back">
            <Ionicons name="arrow-back" size={22} color={theme.text} />
          </Pressable>
          <View style={{ flex: 1 }}>
            <ThemedText style={{ color: theme.text, fontSize: 20, fontWeight: "700" }} numberOfLines={1}>
              Case · {item.sellerOrderNumber}
            </ThemedText>
            <ThemedText type="small" style={{ color: theme.textSecondary }} numberOfLines={1}>
              {item.shopName}
            </ThemedText>
          </View>
          <StatusPill status={item.status} />
        </View>
        <ScrollView contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: insets.bottom + 24 }}
          refreshControl={<RefreshControl refreshing={refreshing}
            onRefresh={() => { setRefreshing(true); void load(); }} tintColor={theme.brand} />}>
          <View style={{ backgroundColor: theme.backgroundElement, borderRadius: 14, padding: 14 }}>
            <CaseDetailBody item={item} perspective="buyer" />
          </View>

          <Pressable onPress={() => router.push(`/(app)/shop/orders/${item.orderId}` as never)}
            accessibilityRole="link" style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <Ionicons name="receipt-outline" size={16} color={theme.brand} />
            <ThemedText type="small" style={{ color: theme.brand }}>View order</ThemedText>
          </Pressable>

          {canWithdrawCase(item) ? (
            <View style={{ gap: 8 }}>
              <PrimaryButton label="Withdraw case" variant="secondary" loading={withdrawing}
                onPress={withdraw} />
              <ThemedText type="small" style={{ color: theme.textSecondary }}>
                Withdraw if the seller has sorted it out with you. The case closes without a refund.
              </ThemedText>
            </View>
          ) : null}
        </ScrollView>
      </SafeAreaView>
    </ThemedView>
  );
}
