/**
 * CartScreen — Figma "Shop — Cart".
 * Route: /(app)/shop/cart
 * Lines grouped by shop with steppers, a promo code that travels to checkout,
 * and a summary. Delivery is the cheapest listed price; checkout quotes the
 * amount actually charged for the address.
 */
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Image } from "expo-image";
import { Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { ThemedView } from "@/components/themed-view";
import { ThemedText } from "@/components/themed-text";
import { LoadingScreen } from "@/shared/components/loading-screen";
import { ErrorState } from "@/shared/components/error-state";
import { PrimaryButton } from "@/shared/components/primary-button";
import { KeyboardAvoiding } from "@/shared/components/keyboard-aware-scroll-view";
import { ActionSheet } from "@/shared/components/social/action-sheet";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import { useSession } from "@/core/session/session-provider";
import { useTheme } from "@/hooks/use-theme";
import { createShopApi } from "../services/shop-api";
import { useMarket } from "../services/use-market";
import { formatMoney, ShopEmpty, ShopUnavailableState } from "../components/shop-ui";
import { isShopModuleUnavailable, shopActionErrorMessage } from "../utils/payment-labels";
import { MarketGate } from "../components/market-picker";
import { cartDelivery, priceWord } from "../utils/delivery";
import type { Cart, CartItem } from "../types/shop-types";
import { appAlert } from "@/shared/components/alert-host";

/** CartService line issue codes → buyer copy. Any issue blocks checkout. */
function cartIssueMessage(item: CartItem): string | null {
  switch (item.issue) {
    case null: return null;
    case "PRODUCT_UNAVAILABLE": return "No longer available";
    case "NOT_AVAILABLE_IN_MARKET": return "Not sold in your country";
    case "PRICE_UNAVAILABLE": return "No price in your currency";
    case "OUT_OF_STOCK": return "Out of stock";
    case "INSUFFICIENT_STOCK": return `Only ${item.availableQuantity} left — reduce the quantity`;
    case "CANNOT_BUY_OWN_PRODUCT": return "You can't buy from your own shop — remove it";
    case "SELLER_NOT_PAYABLE": return "This shop can't take orders yet. Remove it to check out";
    default: return item.issue.replaceAll("_", " ").toLowerCase();
  }
}

export default function CartScreen() {
  const router = useRouter();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { apiClient } = useSession();
  const api = useMemo(() => createShopApi(apiClient), [apiClient]);
  const { market, loading: marketLoading, error: marketError, reload: reloadMarkets } = useMarket();
  const [cart, setCart] = useState<Cart | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [code, setCode] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);

  const load = useCallback(async () => {
    if (!market) return;
    try {
      setCart(await api.cart(market.countryId));
      setError(null);
      setUnavailable(false);
    } catch (cause) {
      if (isShopModuleUnavailable(cause)) {
        setUnavailable(true);
        setError(null);
      } else {
        setError(shopActionErrorMessage(cause, "Could not load your cart."));
      }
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
      appAlert("Cart error", shopActionErrorMessage(cause, "Try again."));
    }
  }, [api, market]);

  if (!market) {
    return (
      <ThemedView style={styles.root}>
        <SafeAreaView style={styles.root}>
          <MarketGate loading={marketLoading} error={marketError} onRetry={() => void reloadMarkets()} />
        </SafeAreaView>
      </ThemedView>
    );
  }
  if (loading) return <LoadingScreen />;

  const count = cart?.groups.reduce((sum, g) => sum + g.items.length, 0) ?? 0;
  const delivery = cart ? cartDelivery(cart) : null;
  const checkout = () => {
    const params = new URLSearchParams({ market: market?.countryId ?? "" });
    if (code.trim()) params.set("code", code.trim().toUpperCase());
    router.push(`/(app)/shop/checkout?${params.toString()}` as never);
  };

  return (
    <ThemedView style={styles.root}>
      <SafeAreaView style={styles.root} edges={["top", "left", "right"]}>
        <View style={styles.topBar}>
          <Pressable onPress={() => router.back()} accessibilityRole="button" accessibilityLabel="Back" style={styles.iconBtn}>
            <Ionicons name="chevron-back" size={22} color={theme.text} />
          </Pressable>
          <ThemedText style={[TextStyles.headline, styles.barTitle]} accessibilityRole="header">
            Cart{count ? ` (${count})` : ""}
          </ThemedText>
          <Pressable onPress={() => setMenuOpen(true)} accessibilityRole="button" accessibilityLabel="More options" style={styles.iconBtn}>
            <Ionicons name="ellipsis-horizontal" size={22} color={theme.text} />
          </Pressable>
        </View>

        {unavailable ? <ShopUnavailableState /> : error ? <ErrorState message={error} onRetry={() => void load()} /> :
         !cart || cart.groups.length === 0 ? (
          <ShopEmpty icon="cart-outline" title="Your cart is empty"
            message="Browse the marketplace to find items you love."
            action={<Pressable onPress={() => router.navigate("/(app)/shop/browse" as never)} accessibilityRole="button">
              <ThemedText style={{ color: theme.brand }}>Start browsing</ThemedText>
            </Pressable>} />
        ) : (
          <KeyboardAvoiding style={styles.root}>
            <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
              {cart.hasIssues ? (
                <View accessibilityRole="alert" style={[styles.notice, { backgroundColor: theme.errorSurface }]}>
                  <Ionicons name="alert-circle-outline" size={18} color={theme.error} />
                  <ThemedText style={[TextStyles.caption, styles.flex, { color: theme.error }]}>
                    Some items need attention before you can check out. Update or remove them below.
                  </ThemedText>
                </View>
              ) : null}
              {cart.otherCurrencyCarts.length > 0 ? (
                <View style={[styles.notice, { backgroundColor: theme.surface }]}>
                  <Ionicons name="information-circle-outline" size={18} color={theme.textSecondary} />
                  <ThemedText style={[TextStyles.caption, styles.flex]} themeColor="textSecondary">
                    You also have {cart.otherCurrencyCarts
                      .map((c) => `${c.itemCount} item${c.itemCount === 1 ? "" : "s"} in ${c.currencyCode}`)
                      .join(", ")} — those are checked out separately.
                  </ThemedText>
                </View>
              ) : null}

              {cart.groups.map((group) => (
                <View key={group.shopId}>
                  <Pressable
                    onPress={() => router.push(`/(app)/shop/shop/${group.shopId}?market=${market?.countryId}` as never)}
                    accessibilityRole="button"
                    style={styles.shop}>
                    <Ionicons name="storefront-outline" size={16} color={theme.textSecondary} />
                    <ThemedText style={TextStyles.labelSmall} themeColor="textSecondary">{group.shopName}</ThemedText>
                  </Pressable>
                  {group.items.map((item) => (
                    <View key={item.id} style={[styles.line, { borderBottomColor: theme.borderSubtle }]}>
                      <Image transition={150} source={{ uri: item.imageUrl ?? undefined }}
                        style={[styles.thumb, { backgroundColor: theme.categoryShopSubtle }]} />
                      <View style={styles.lineText}>
                        <ThemedText style={TextStyles.name} numberOfLines={2}>{item.productName}</ThemedText>
                        <ThemedText style={TextStyles.caption} themeColor="textSecondary" numberOfLines={1}>
                          {[item.variantLabel, group.shopName].filter(Boolean).join(" · ")}
                        </ThemedText>
                        <ThemedText style={TextStyles.labelSmall}>{formatMoney(item.unitPrice)}</ThemedText>
                        {cartIssueMessage(item) ? (
                          <ThemedText style={[TextStyles.caption, { color: theme.error }]}>
                            {cartIssueMessage(item)}
                          </ThemedText>
                        ) : null}
                      </View>
                      <View style={styles.stepper}>
                        <Step
                          icon={item.quantity > 1 ? "remove" : "trash-outline"}
                          label={item.quantity > 1 ? `Decrease quantity of ${item.productName}` : `Remove ${item.productName}`}
                          onPress={() => void updateQuantity(item.id, item.quantity - 1)}
                        />
                        <ThemedText style={[TextStyles.name, styles.quantity]}>{item.quantity}</ThemedText>
                        <Step
                          icon="add"
                          label={`Increase quantity of ${item.productName}`}
                          onPress={() => void updateQuantity(item.id, item.quantity + 1)}
                        />
                      </View>
                    </View>
                  ))}
                </View>
              ))}

              <View style={styles.promo}>
                <ThemedText style={TextStyles.labelSmall} themeColor="textSecondary">Promo code</ThemedText>
                <TextInput
                  value={code}
                  onChangeText={setCode}
                  placeholder="Enter code"
                  placeholderTextColor={theme.textMuted}
                  autoCapitalize="characters"
                  autoCorrect={false}
                  maxLength={50}
                  accessibilityLabel="Promo code"
                  style={[styles.input, { color: theme.text, backgroundColor: theme.surface, borderColor: theme.borderDefault }]}
                />
                <ThemedText style={TextStyles.caption} themeColor="textSecondary">Applied at checkout.</ThemedText>
              </View>

              <View style={styles.summary}>
                <Line label="Subtotal" value={formatMoney(cart.subtotal)} />
                <Line label={delivery ? "Delivery from" : "Delivery"} value={priceWord(delivery)} />
                {delivery ? (
                  <View style={styles.summaryRow}>
                    <ThemedText style={TextStyles.headline}>Estimated total</ThemedText>
                    <ThemedText style={TextStyles.headline}>
                      {formatMoney({ ...cart.subtotal, amountMinor: cart.subtotal.amountMinor + delivery.amountMinor })}
                    </ThemedText>
                  </View>
                ) : null}
                <View style={styles.secure}>
                  <Ionicons name="lock-closed-outline" size={14} color={theme.textSecondary} />
                  <ThemedText style={[TextStyles.caption, styles.flex]} themeColor="textSecondary">
                    The final total, including any tax, is shown before you pay.
                  </ThemedText>
                </View>
              </View>
            </ScrollView>
            <View style={[styles.bottomBar, {
              backgroundColor: theme.background, borderTopColor: theme.borderSubtle,
              paddingBottom: Math.max(insets.bottom, Spacing.two),
            }]}>
              <PrimaryButton label="Checkout" disabled={cart.hasIssues} onPress={checkout} />
            </View>
          </KeyboardAvoiding>
        )}
      </SafeAreaView>

      <ActionSheet
        visible={menuOpen}
        onClose={() => setMenuOpen(false)}
        groups={[[
          { key: "wishlist", label: "Wishlist", icon: "heart-outline",
            onPress: () => router.push("/(app)/shop/wishlist" as never) },
          { key: "orders", label: "My orders", icon: "receipt-outline",
            onPress: () => router.push("/(app)/shop/orders" as never) },
        ]]}
      />
    </ThemedView>
  );
}

function Step({ icon, label, onPress }: { icon: "add" | "remove" | "trash-outline"; label: string; onPress: () => void }) {
  const theme = useTheme();
  return (
    <Pressable onPress={onPress} hitSlop={6} accessibilityRole="button" accessibilityLabel={label}
      style={[styles.step, { borderColor: theme.borderDefault }]}>
      <Ionicons name={icon} size={icon === "trash-outline" ? 16 : 18} color={theme.text} />
    </Pressable>
  );
}

function Line({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.summaryRow}>
      <ThemedText style={TextStyles.body} themeColor="textSecondary">{label}</ThemedText>
      <ThemedText style={TextStyles.body}>{value}</ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  topBar: { flexDirection: "row", alignItems: "center", height: 52, paddingHorizontal: 4, gap: 4 },
  barTitle: { flex: 1, textAlign: "center" },
  iconBtn: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  scroll: { paddingBottom: Spacing.four },
  notice: {
    flexDirection: "row", alignItems: "center", gap: Spacing.two, borderRadius: BorderRadius.md,
    padding: 12, marginHorizontal: Spacing.three, marginTop: Spacing.two,
  },
  shop: { flexDirection: "row", alignItems: "center", gap: Spacing.two, paddingHorizontal: Spacing.three, paddingTop: 12, paddingBottom: 4 },
  line: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: Spacing.three, paddingVertical: 12, borderBottomWidth: 1 },
  thumb: { width: 64, height: 64, borderRadius: BorderRadius.sm },
  lineText: { flex: 1, gap: 2 },
  stepper: { flexDirection: "row", alignItems: "center", gap: Spacing.two },
  step: { width: 32, height: 32, borderRadius: 16, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  quantity: { minWidth: 20, textAlign: "center" },
  promo: { paddingHorizontal: Spacing.three, paddingTop: Spacing.three, gap: 4 },
  input: { borderWidth: 1, borderRadius: BorderRadius.md, paddingHorizontal: Spacing.three, paddingVertical: 12, fontSize: 15 },
  summary: { paddingHorizontal: Spacing.three, paddingTop: 20, gap: Spacing.two },
  summaryRow: { flexDirection: "row", justifyContent: "space-between", gap: 12 },
  secure: { flexDirection: "row", alignItems: "center", gap: 4, paddingTop: 4 },
  bottomBar: { paddingHorizontal: Spacing.three, paddingTop: 12, borderTopWidth: 1 },
});
