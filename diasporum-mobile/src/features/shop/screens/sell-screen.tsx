/**
 * SellScreen — the Shop's Sell section.
 * Route: /(app)/shop/sell
 * New sellers get the onboarding card, the backend's setup steps, the market
 * picker and "Start selling"; existing sellers get a card per shop (opens its
 * dashboard, with a "New listing" shortcut) and links to open another shop.
 */
import React, { useCallback, useMemo, useState } from "react";
import { Image } from "expo-image";
import { FlatList, Pressable, RefreshControl, ScrollView, StyleSheet, View } from "react-native";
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
import { Card } from "@/shared/components/concept-kit";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import { createShopApi } from "../services/shop-api";
import { ShopEmpty, StatusPill } from "../components/shop-ui";
import { defaultOnboardingMarket, MarketPicker, OnboardingSteps } from "../components/onboarding-steps";
import type { SellerOnboarding, SellerShop } from "../types/shop-types";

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
  const refreshControl = (
    <RefreshControl refreshing={refreshing}
      onRefresh={() => { setRefreshing(true); void load(); }} tintColor={theme.brand} />
  );

  return (
    <ThemedView style={styles.root}>
      <SafeAreaView style={styles.root} edges={["left", "right"]}>
        {error || !data ? (
          <ErrorState message={error ?? "Could not load your shops."}
            onRetry={() => { setLoading(true); void load(); }} />
        ) : shops.length === 0 ? (
          <ScrollView contentContainerStyle={styles.onboarding} refreshControl={refreshControl}>
            <Card style={styles.hero}>
              <View style={[styles.heroIcon, { backgroundColor: theme.brandSubtle }]}>
                <Ionicons name="storefront-outline" size={28} color={theme.brand} />
              </View>
              <ThemedText style={TextStyles.title} accessibilityRole="header">Sell on Diasporum</ThemedText>
              <ThemedText style={TextStyles.body} themeColor="textSecondary">
                List items from your diaspora community — clothing, food, crafts and more.
                Set up your shop in a few steps, upload products, and start selling.
              </ThemedText>
            </Card>
            <OnboardingSteps steps={data.steps} />
            {data.onboardingMarkets.length === 0 ? (
              <ThemedText style={[TextStyles.secondary, { color: theme.warning }]}>
                Selling isn&apos;t open in any country yet. Check back soon.
              </ThemedText>
            ) : (
              <>
                {existingIndividual ? (
                  <ThemedText style={TextStyles.caption} themeColor="textSecondary">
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
              <ThemedText style={[TextStyles.secondary, { color: theme.error }]} accessibilityRole="alert">
                {onboardError}
              </ThemedText>
            ) : null}
            <PrimaryButton label={existingIndividual ? "Create my shop" : "Start selling"}
              onPress={() => void startOnboarding()} loading={onboarding}
              disabled={data.onboardingMarkets.length === 0 || !marketId} />
            <Pressable onPress={() => router.push("/(app)/shop/seller/onboarding?type=business" as never)}
              accessibilityRole="button" style={styles.textLink}>
              <ThemedText style={TextStyles.labelSmall} themeColor="textBrand">Sell as a business instead</ThemedText>
            </Pressable>
          </ScrollView>
        ) : (
          <FlatList
            data={shops}
            keyExtractor={(s) => s.id}
            refreshControl={refreshControl}
            contentContainerStyle={styles.list}
            ListHeaderComponent={
              <View style={styles.listHeader}>
                <View style={styles.headerText}>
                  <ThemedText style={TextStyles.title} accessibilityRole="header">Sell</ThemedText>
                  <ThemedText style={TextStyles.secondary} themeColor="textSecondary">
                    Your shops and listings
                  </ThemedText>
                </View>
                {pendingSteps ? <OnboardingSteps steps={data.steps} /> : null}
              </View>
            }
            renderItem={({ item: shop }) => (
              <SellerShopCard
                shop={shop}
                onOpen={() => router.push(`/(app)/shop/seller?shopId=${shop.id}` as never)}
                onNewListing={() => router.push(`/(app)/shop/seller/product-editor?shopId=${shop.id}` as never)}
              />
            )}
            ListFooterComponent={
              <Card style={styles.more}>
                <MoreRow icon="add-circle-outline" label="Add another listing shop"
                  onPress={() => router.push("/(app)/shop/seller/onboarding?type=individual" as never)} />
                <View style={[styles.divider, { backgroundColor: theme.borderSubtle }]} />
                <MoreRow icon="briefcase-outline" label="Open a business shop"
                  onPress={() => router.push("/(app)/shop/seller/onboarding?type=business" as never)} />
              </Card>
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

/** One of the member's shops: opens its dashboard, with a shortcut to list a new item. */
function SellerShopCard({
  shop,
  onOpen,
  onNewListing,
}: {
  shop: SellerShop;
  onOpen: () => void;
  onNewListing: () => void;
}) {
  const theme = useTheme();
  return (
    <Card elevated>
      <Pressable onPress={onOpen} accessibilityRole="button" accessibilityLabel={`Open ${shop.name}`}
        style={({ pressed }) => [styles.shopRow, pressed && styles.pressed]}>
        {shop.logoUrl ? (
          <Image transition={150} source={{ uri: shop.logoUrl }} style={styles.shopLogo} />
        ) : (
          <View style={[styles.shopLogo, styles.shopIcon, { backgroundColor: theme.categoryShopSubtle }]}>
            <Ionicons name={shop.sellerType === "BUSINESS" ? "briefcase-outline" : "storefront-outline"}
              size={22} color={theme.categoryShop} />
          </View>
        )}
        <View style={styles.shopText}>
          <ThemedText style={TextStyles.name} numberOfLines={1}>{shop.name}</ThemedText>
          <View style={styles.shopMeta}>
            <StatusPill status={shop.status} />
            <ThemedText style={TextStyles.caption} themeColor="textSecondary" numberOfLines={1}>
              {shop.sellerType === "BUSINESS" ? shop.sellerDisplayName : "Individual"}
            </ThemedText>
          </View>
        </View>
        <Ionicons name="chevron-forward" size={18} color={theme.textSecondary} />
      </Pressable>
      <View style={[styles.shopActions, { borderTopColor: theme.borderSubtle }]}>
        <PrimaryButton label="New listing" variant="secondary" onPress={onNewListing} style={styles.flex} />
        <PrimaryButton label="Manage shop" variant="ghost" onPress={onOpen} style={styles.flex} />
      </View>
    </Card>
  );
}

function MoreRow({
  icon,
  label,
  onPress,
}: {
  icon: "add-circle-outline" | "briefcase-outline";
  label: string;
  onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <Pressable onPress={onPress} accessibilityRole="button"
      style={({ pressed }) => [styles.moreRow, pressed && styles.pressed]}>
      <Ionicons name={icon} size={20} color={theme.textBrand} />
      <ThemedText style={[TextStyles.name, styles.flex]} themeColor="textBrand">{label}</ThemedText>
      <Ionicons name="chevron-forward" size={16} color={theme.textSecondary} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  pressed: { opacity: 0.8 },
  onboarding: { flexGrow: 1, padding: Spacing.three, gap: Spacing.three },
  hero: { padding: Spacing.four, gap: 12 },
  heroIcon: { width: 56, height: 56, borderRadius: BorderRadius.full, alignItems: "center", justifyContent: "center" },
  textLink: { alignSelf: "center", paddingVertical: Spacing.two },
  list: { padding: Spacing.three, gap: 12 },
  listHeader: { gap: 12, marginBottom: Spacing.one },
  headerText: { gap: 2 },
  shopRow: { flexDirection: "row", alignItems: "center", gap: 12, padding: Spacing.three },
  shopLogo: { width: 48, height: 48, borderRadius: BorderRadius.md },
  shopIcon: { alignItems: "center", justifyContent: "center" },
  shopText: { flex: 1, gap: 6 },
  shopMeta: { flexDirection: "row", alignItems: "center", gap: Spacing.two },
  shopActions: {
    flexDirection: "row", gap: Spacing.two, paddingHorizontal: Spacing.three, paddingVertical: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  more: { marginTop: Spacing.one },
  moreRow: { flexDirection: "row", alignItems: "center", gap: 12, padding: Spacing.three },
  divider: { height: StyleSheet.hairlineWidth, marginLeft: Spacing.three },
});
