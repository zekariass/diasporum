import React, { useCallback, useMemo, useState } from "react";
import { FlatList, Pressable, RefreshControl, ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { ThemedView } from "@/components/themed-view";
import { ThemedText } from "@/components/themed-text";
import { LoadingScreen } from "@/shared/components/loading-screen";
import { ErrorState } from "@/shared/components/error-state";
import { PrimaryButton } from "@/shared/components/primary-button";
import { useSession } from "@/core/session/session-provider";
import { useTheme } from "@/hooks/use-theme";
import { ApiError } from "@/core/api/api-error";
import { createShopApi } from "../services/shop-api";
import { ShopEmpty, StatusPill } from "../components/shop-ui";
import { defaultOnboardingMarket, MarketPicker, OnboardingSteps } from "../components/onboarding-steps";
import type { SellerOnboarding } from "../types/shop-types";

/** Sell tab — onboarding entry for new sellers, shop list for existing ones. */
export default function SellScreen() {
  const router = useRouter();
  const theme = useTheme();
  const { apiClient, session } = useSession();
  const api = useMemo(() => createShopApi(apiClient), [apiClient]);

  const [data, setData] = useState<SellerOnboarding | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [marketId, setMarketId] = useState<string | null>(null);
  const [onboarding, setOnboarding] = useState(false);
  const [onboardError, setOnboardError] = useState<string | null>(null);

  const profileCountryId = session?.profile?.currentCountryId ?? session?.profile?.originCountryId ?? null;
  const displayName = session?.profile?.displayName ?? null;

  const load = useCallback(async () => {
    try {
      const next = await api.onboarding();
      setData(next);
      const individual = next.sellers.find((s) => s.seller.sellerType === "INDIVIDUAL");
      setMarketId((current) => current
        ?? defaultOnboardingMarket(next.onboardingMarkets, individual?.seller.legalCountryId ?? profileCountryId));
      setError(null);
    } catch (cause) {
      setError(ApiError.isApiError(cause) ? cause.userMessage : "Could not load your shops.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [api, profileCountryId]);

  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const startOnboarding = useCallback(async () => {
    if (!data) return;
    setOnboarding(true);
    setOnboardError(null);
    try {
      if (!marketId) throw new Error("Choose the country you sell from.");
      const name = displayName?.trim() || "My shop";
      // Reuse an existing individual seller (e.g. one whose shop was never created).
      const existing = data.sellers.find((s) => s.seller.sellerType === "INDIVIDUAL");
      const sellerId = existing?.seller.id ?? (await api.createSeller({
        sellerType: "INDIVIDUAL", legalCountryId: marketId, legalName: name, displayName: name,
      })).id;
      const created = await api.createShop({
        sellerId, name: `${name}'s shop`, marketCountryId: marketId,
      });
      router.push(`/(app)/shop/seller?shopId=${created.shop.id}` as never);
    } catch (cause) {
      setOnboardError(ApiError.isApiError(cause) ? cause.userMessage
        : cause instanceof Error ? cause.message : "Could not start selling.");
      void load();
    } finally {
      setOnboarding(false);
    }
  }, [api, data, displayName, load, marketId, router]);

  if (loading) return <LoadingScreen />;

  const shops = data?.shops ?? [];
  const existingIndividual = data?.sellers.find((s) => s.seller.sellerType === "INDIVIDUAL") ?? null;
  const pendingSteps = (data?.steps ?? []).some((s) => s.status !== "DONE");

  return (
    <ThemedView style={{ flex: 1 }}>
      <SafeAreaView style={{ flex: 1 }} edges={["top", "left", "right"]}>
        {error || !data ? (
          <ErrorState message={error ?? "Could not load your shops."}
            onRetry={() => { setLoading(true); void load(); }} />
        ) : shops.length === 0 ? (
          <ScrollView contentContainerStyle={{ flexGrow: 1, padding: 24, justifyContent: "center", gap: 18 }}
            refreshControl={<RefreshControl refreshing={refreshing}
              onRefresh={() => { setRefreshing(true); void load(); }} tintColor={theme.primary} />}>
            <Ionicons name="storefront-outline" size={56} color={theme.primary} />
            <ThemedText style={{ color: theme.text, fontSize: 20, fontWeight: "700" }}>Sell on Diasporum</ThemedText>
            <ThemedText style={{ color: theme.textSecondary, lineHeight: 21 }}>
              List items from your diaspora community — clothing, food, crafts and more.
              Set up your shop in a few steps, upload products, and start selling.
            </ThemedText>
            <OnboardingSteps steps={data.steps} />
            {data.onboardingMarkets.length === 0 ? (
              <ThemedText style={{ color: theme.warning }}>
                Selling isn&apos;t open in any country yet. Check back soon.
              </ThemedText>
            ) : (
              <>
                {existingIndividual ? (
                  <ThemedText type="small" style={{ color: theme.textSecondary }}>
                    You&apos;re registered as {existingIndividual.seller.displayName}
                    {existingIndividual.seller.legalCountryName ? ` (${existingIndividual.seller.legalCountryName})` : ""}.
                    Create your shop to continue.
                  </ThemedText>
                ) : null}
                <MarketPicker markets={data.onboardingMarkets} selectedId={marketId} onSelect={setMarketId}
                  label={existingIndividual ? "Shop market" : "Selling from"} />
              </>
            )}
            {onboardError ? (
              <ThemedText style={{ color: theme.error }} accessibilityRole="alert">{onboardError}</ThemedText>
            ) : null}
            <PrimaryButton label={existingIndividual ? "Create my shop" : "Start selling"}
              onPress={() => void startOnboarding()} loading={onboarding}
              disabled={data.onboardingMarkets.length === 0 || !marketId} />
            <Pressable onPress={() => router.push("/(app)/shop/seller/onboarding?type=business" as never)}>
              <ThemedText style={{ color: theme.primary, textAlign: "center" }}>
                Sell as a business instead
              </ThemedText>
            </Pressable>
          </ScrollView>
        ) : (
          <FlatList
            data={shops}
            keyExtractor={(s) => s.id}
            refreshControl={<RefreshControl refreshing={refreshing}
              onRefresh={() => { setRefreshing(true); void load(); }} tintColor={theme.primary} />}
            contentContainerStyle={{ padding: 16, gap: 12 }}
            ListHeaderComponent={
              <View style={{ gap: 12, marginBottom: 8 }}>
                <View style={{ gap: 4 }}>
                  <ThemedText style={{ color: theme.text, fontSize: 20, fontWeight: "700" }}>Sell</ThemedText>
                  <ThemedText type="small" style={{ color: theme.textSecondary }}>
                    Your shops and listings
                  </ThemedText>
                </View>
                {pendingSteps ? <OnboardingSteps steps={data.steps} /> : null}
              </View>
            }
            renderItem={({ item: shop }) => (
              <Pressable
                onPress={() => router.push(`/(app)/shop/seller?shopId=${shop.id}` as never)}
                accessibilityRole="button"
                style={({ pressed }) => ({
                  flexDirection: "row", alignItems: "center", gap: 12,
                  backgroundColor: theme.backgroundElement, borderRadius: 14,
                  padding: 14, opacity: pressed ? 0.8 : 1,
                })}
              >
                <Ionicons
                  name={shop.sellerType === "BUSINESS" ? "briefcase" : "storefront"}
                  size={30} color={theme.primary}
                />
                <View style={{ flex: 1, gap: 4 }}>
                  <ThemedText type="smallBold" style={{ color: theme.text }}>
                    {shop.name}
                  </ThemedText>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                    <StatusPill status={shop.status} />
                    <ThemedText type="small" style={{ color: theme.textMuted }}>
                      {shop.sellerType === "BUSINESS" ? shop.sellerDisplayName : "Individual"}
                    </ThemedText>
                  </View>
                </View>
                <Ionicons name="chevron-forward" size={18} color={theme.textMuted} />
              </Pressable>
            )}
            ListFooterComponent={
              <View style={{ alignItems: "center", gap: 10, padding: 10 }}>
                <Pressable onPress={() => router.push("/(app)/shop/seller/onboarding?type=individual" as never)}>
                  <ThemedText style={{ color: theme.primary }}>Add another listing shop</ThemedText>
                </Pressable>
                <Pressable onPress={() => router.push("/(app)/shop/seller/onboarding?type=business" as never)}>
                  <ThemedText style={{ color: theme.primary }}>Open a business shop</ThemedText>
                </Pressable>
              </View>
            }
            ListEmptyComponent={
              <ShopEmpty icon="storefront-outline" title="No shops yet"
                message="Create your first shop to start selling." />
            }
          />
        )}
      </SafeAreaView>
    </ThemedView>
  );
}
