import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Alert, Image, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { TextStyles } from "@/shared/theme/text-styles";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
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
import { useMarket } from "../services/use-market";
import { formatMoney, ShopEmpty } from "../components/shop-ui";
import type { Cart, CartItem } from "../types/shop-types";

/** CartService line issue codes → buyer copy. Any issue blocks checkout. */
function cartIssueMessage(item: CartItem): string | null {
  switch (item.issue) {
    case null: return null;
    case "PRODUCT_UNAVAILABLE": return "No longer available";
    case "NOT_AVAILABLE_IN_MARKET": return "Not sold in your country";
    case "PRICE_UNAVAILABLE": return "No price in your currency";
    case "OUT_OF_STOCK": return "Out of stock";
    case "INSUFFICIENT_STOCK": return `Only ${item.availableQuantity} left — reduce the quantity`;
    default: return item.issue.replaceAll("_", " ").toLowerCase();
  }
}

export default function CartScreen() {
  const router = useRouter();
  const theme = useTheme();
  const { apiClient } = useSession();
  const api = useMemo(() => createShopApi(apiClient), [apiClient]);
  const { market } = useMarket();
  const [cart, setCart] = useState<Cart | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!market) return;
    try {
      setCart(await api.cart(market.countryId));
      setError(null);
    } catch (cause) {
      setError(ApiError.isApiError(cause) ? cause.userMessage : "Could not load your cart.");
    } finally {
      setLoading(false);
    }
  }, [api, market]);

  useEffect(() => { queueMicrotask(() => { setLoading(true); void load(); }); }, [load]);

  const updateQuantity = useCallback(async (itemId: string, quantity: number) => {
    try {
      setCart(quantity <= 0 ? await api.removeCartItem(itemId, market?.countryId ?? "")
        : await api.updateCartItem(itemId, quantity, market?.countryId ?? ""));
    } catch (cause) {
      Alert.alert("Cart error", ApiError.isApiError(cause) ? cause.userMessage : "Try again.");
    }
  }, [api, market]);

  if (loading) return <LoadingScreen />;

  const totalItems = cart?.groups.reduce((sum, g) => sum + g.items.length, 0) ?? 0;

  return (
    <ThemedView style={{ flex: 1 }}>
      <SafeAreaView style={{ flex: 1 }} edges={["top", "left", "right"]}>
        <View style={{ flexDirection: "row", alignItems: "center", padding: 16, gap: 12 }}>
          <Pressable onPress={() => router.back()} accessibilityLabel="Back">
            <Ionicons name="arrow-back" size={22} color={theme.text} />
          </Pressable>
          <ThemedText style={TextStyles.headline}>
            Cart{totalItems ? ` (${totalItems})` : ""}
          </ThemedText>
        </View>

        {error ? <ErrorState message={error} onRetry={() => void load()} /> :
         !cart || cart.groups.length === 0 ? (
          <ShopEmpty icon="cart-outline" title="Your cart is empty"
            message="Browse the marketplace to find items you love."
            action={<Pressable onPress={() => router.navigate("/(app)/(tabs)/" as never)}>
              <ThemedText style={{ color: theme.primary }}>Start browsing</ThemedText>
            </Pressable>} />
        ) : (
          <>
            <ScrollView contentContainerStyle={{ padding: 16, gap: 18, paddingBottom: 150 }}>
              {cart.hasIssues ? (
                <View accessibilityRole="alert" style={{ flexDirection: "row", gap: 8, alignItems: "center",
                  backgroundColor: theme.errorSurface, borderRadius: 12, padding: 12 }}>
                  <Ionicons name="alert-circle-outline" size={18} color={theme.error} />
                  <ThemedText type="small" style={{ color: theme.error, flex: 1 }}>
                    Some items need attention before you can check out. Update or remove them below.
                  </ThemedText>
                </View>
              ) : null}
              {cart.otherCurrencyCarts.length > 0 ? (
                <View style={{ flexDirection: "row", gap: 8, alignItems: "center",
                  backgroundColor: theme.backgroundElement, borderRadius: 12, padding: 12 }}>
                  <Ionicons name="information-circle-outline" size={18} color={theme.textSecondary} />
                  <ThemedText type="small" style={{ color: theme.textSecondary, flex: 1 }}>
                    You also have {cart.otherCurrencyCarts
                      .map((c) => `${c.itemCount} item${c.itemCount === 1 ? "" : "s"} in ${c.currencyCode}`)
                      .join(", ")} — those are checked out separately.
                  </ThemedText>
                </View>
              ) : null}
              {cart.groups.map((group) => (
                <View key={group.shopId} style={{ gap: 10 }}>
                  <Pressable
                    onPress={() => router.push(`/(app)/shop/shop/${group.shopId}?market=${market?.countryId}` as never)}
                    style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                    <Ionicons name="storefront-outline" size={16} color={theme.primary} />
                    <ThemedText type="smallBold" style={{ color: theme.text }}>
                      {group.shopName}
                    </ThemedText>
                  </Pressable>
                  {group.items.map((item) => (
                    <View key={item.id} style={{ flexDirection: "row", gap: 12,
                      paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth,
                      borderBottomColor: theme.divider }}>
                      <Image source={{ uri: item.imageUrl ?? undefined }}
                        style={{ width: 64, height: 64, borderRadius: 8,
                          backgroundColor: theme.selected }} />
                      <View style={{ flex: 1, gap: 4 }}>
                        <ThemedText numberOfLines={2} type="smallBold"
                          style={{ color: theme.text }}>{item.productName}</ThemedText>
                        {item.variantLabel ? (
                          <ThemedText type="small" style={{ color: theme.textSecondary }}>
                            {item.variantLabel}
                          </ThemedText>
                        ) : null}
                        <ThemedText type="smallBold" style={{ color: theme.text }}>
                          {formatMoney(item.unitPrice)}
                        </ThemedText>
                        {cartIssueMessage(item) ? (
                          <ThemedText type="small" style={{ color: theme.error }}>
                            {cartIssueMessage(item)}
                          </ThemedText>
                        ) : null}
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 14, marginTop: 4 }}>
                          <Pressable onPress={() => void updateQuantity(item.id, item.quantity - 1)}
                            accessibilityLabel="Decrease quantity" hitSlop={8}>
                            <View style={[stepper, { borderColor: theme.borderDefault }]}><Ionicons name="remove" size={18} color={theme.text} /></View>
                          </Pressable>
                          <ThemedText type="smallBold" style={{ color: theme.text }}>
                            {item.quantity}
                          </ThemedText>
                          <Pressable onPress={() => void updateQuantity(item.id, item.quantity + 1)}
                            accessibilityLabel="Increase quantity" hitSlop={8}>
                            <View style={[stepper, { borderColor: theme.borderDefault }]}><Ionicons name="add" size={18} color={theme.text} /></View>
                          </Pressable>
                          <Pressable onPress={() => void updateQuantity(item.id, 0)}
                            accessibilityLabel="Remove" hitSlop={8} style={{ marginLeft: "auto" }}>
                            <Ionicons name="trash-outline" size={20} color={theme.error} />
                          </Pressable>
                        </View>
                      </View>
                    </View>
                  ))}
                </View>
              ))}
            </ScrollView>
            <View style={{ position: "absolute", bottom: 0, left: 0, right: 0, padding: 16,
              paddingBottom: 28, backgroundColor: theme.background,
              borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.divider, gap: 8 }}>
              <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                <ThemedText type="smallBold" style={{ color: theme.text }}>Subtotal</ThemedText>
                <ThemedText type="smallBold" style={{ color: theme.text }}>
                  {formatMoney(cart.subtotal)}
                </ThemedText>
              </View>
              <PrimaryButton label="Continue to checkout" disabled={cart.hasIssues}
                onPress={() => router.push(`/(app)/shop/checkout?market=${market?.countryId}` as never)} />
            </View>
          </>
        )}
      </SafeAreaView>
    </ThemedView>
  );
}

const stepper = {
  width: 32, height: 32, borderRadius: 16, borderWidth: 1,
  alignItems: "center", justifyContent: "center",
} as const;
