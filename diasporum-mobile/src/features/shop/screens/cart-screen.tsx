/**
 * CartScreen — concept "Checkout" (Figma 29:1863), first step.
 * Route: /(app)/shop/cart
 * A card per shop with its lines and pill steppers, a promo code that travels
 * to checkout, and a summary card. Delivery is the cheapest listed price;
 * checkout quotes the amount actually charged for the address.
 */
import React, { useCallback, useEffect, useMemo, useState } from "react";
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
import { Card, LargeTitleHeader, RoundIconButton } from "@/shared/components/concept-kit";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import { useSession } from "@/core/session/session-provider";
import { useTheme } from "@/hooks/use-theme";
import { createShopApi } from "../services/shop-api";
import { useMarket } from "../services/use-market";
import { formatMoney, ShopEmpty, ShopUnavailableState } from "../components/shop-ui";
import { isShopModuleUnavailable, shopActionErrorMessage } from "../utils/payment-labels";
import { MarketGate } from "../components/market-picker";
import { LineThumb, QuantityStepper, SecureNote, SummaryRow } from "../components/checkout-parts";
import { cartDelivery, priceWord } from "../utils/delivery";
import type { Cart, CartItem } from "../types/shop-types";
import { appAlert } from "@/shared/components/alert-host";
import { shownVariantLabel } from "../utils/variant-label";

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
  // Lines with a quantity change in flight. Their stepper is locked until the
  // server answers, so a quick double tap can't send two changes built from
  // the same stale quantity (or remove a line twice).
  const [updating, setUpdating] = useState<ReadonlySet<string>>(() => new Set());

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
    setUpdating((current) => new Set(current).add(itemId));
    try {
      setCart(quantity <= 0 ? await api.removeCartItem(itemId, market?.countryId ?? "")
        : await api.updateCartItem(itemId, quantity, market?.countryId ?? ""));
    } catch (cause) {
      appAlert("Cart error", shopActionErrorMessage(cause, "Try again."));
    } finally {
      setUpdating((current) => {
        const next = new Set(current);
        next.delete(itemId);
        return next;
      });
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
  const sellers = cart?.groups.length ?? 0;
  const subtitle = count
    ? `${count} item${count === 1 ? "" : "s"} from ${sellers} seller${sellers === 1 ? "" : "s"}`
    : undefined;
  const delivery = cart ? cartDelivery(cart) : null;
  const checkout = () => {
    const params = new URLSearchParams({ market: market?.countryId ?? "" });
    if (code.trim()) params.set("code", code.trim().toUpperCase());
    router.push(`/(app)/shop/checkout?${params.toString()}` as never);
  };

  return (
    <ThemedView style={styles.root}>
      <SafeAreaView style={styles.root} edges={["top", "left", "right"]}>
        <LargeTitleHeader
          title="Cart"
          subtitle={subtitle}
          back
          actions={<RoundIconButton icon="ellipsis-horizontal" label="More options" onPress={() => setMenuOpen(true)} />}
        />

        {unavailable ? <ShopUnavailableState /> : error ? <ErrorState message={error} onRetry={() => void load()} /> :
         !cart || cart.groups.length === 0 ? (
          <ShopEmpty icon="cart-outline" title="Your cart is empty"
            message="Browse the marketplace to find items you love."
            action={<PrimaryButton label="Start browsing" variant="secondary"
              onPress={() => router.navigate("/(app)/shop/browse" as never)} />} />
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
                <Card key={group.shopId} elevated>
                  <Pressable
                    onPress={() => router.push(`/(app)/shop/shop/${group.shopId}?market=${market?.countryId}` as never)}
                    accessibilityRole="button"
                    accessibilityLabel={`Visit ${group.shopName}`}
                    style={[styles.shop, { borderBottomColor: theme.borderSubtle }]}>
                    <Ionicons name="storefront-outline" size={16} color={theme.categoryShop} />
                    <ThemedText style={[TextStyles.labelSmall, styles.flex]} numberOfLines={1}>{group.shopName}</ThemedText>
                    <Ionicons name="chevron-forward" size={16} color={theme.textSecondary} />
                  </Pressable>
                  {group.items.map((item, index) => (
                    <View key={item.id}
                      style={[styles.line, index > 0 && [styles.lineDivider, { borderTopColor: theme.borderSubtle }]]}>
                      <LineThumb uri={item.imageUrl} />
                      <View style={styles.lineText}>
                        <ThemedText style={TextStyles.name} numberOfLines={2}>{item.productName}</ThemedText>
                        {shownVariantLabel(item.variantLabel) ? (
                          <ThemedText style={TextStyles.caption} themeColor="textSecondary" numberOfLines={1}>
                            {shownVariantLabel(item.variantLabel)}
                          </ThemedText>
                        ) : null}
                        <ThemedText style={TextStyles.labelSmall}>{formatMoney(item.unitPrice)}</ThemedText>
                        {cartIssueMessage(item) ? (
                          <ThemedText style={[TextStyles.caption, { color: theme.error }]}>
                            {cartIssueMessage(item)}
                          </ThemedText>
                        ) : null}
                      </View>
                      <QuantityStepper
                        quantity={item.quantity}
                        itemName={item.productName}
                        disabled={updating.has(item.id)}
                        onChange={(quantity) => void updateQuantity(item.id, quantity)}
                      />
                    </View>
                  ))}
                </Card>
              ))}

              <Card style={styles.cardBody}>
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
                  style={[styles.input, { color: theme.textPrimary, backgroundColor: theme.surface, borderColor: theme.borderSubtle }]}
                />
                <ThemedText style={TextStyles.caption} themeColor="textSecondary">Applied at checkout.</ThemedText>
              </Card>

              <Card style={styles.cardBody}>
                <SummaryRow label="Subtotal" value={formatMoney(cart.subtotal)} />
                <SummaryRow label={delivery ? "Delivery from" : "Delivery"} value={priceWord(delivery)} />
                {delivery ? (
                  <View style={[styles.totalRow, { borderTopColor: theme.borderSubtle }]}>
                    <SummaryRow
                      total
                      label="Estimated total"
                      value={formatMoney({ ...cart.subtotal, amountMinor: cart.subtotal.amountMinor + delivery.amountMinor })}
                    />
                  </View>
                ) : null}
              </Card>
            </ScrollView>
            <View style={[styles.bottomBar, {
              backgroundColor: theme.canvas, borderTopColor: theme.borderSubtle,
              paddingBottom: Math.max(insets.bottom, Spacing.two),
            }]}>
              <PrimaryButton label="Checkout" disabled={cart.hasIssues} onPress={checkout} />
              <SecureNote>The final total, including any tax, is shown before you pay.</SecureNote>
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

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  scroll: { paddingHorizontal: Spacing.three, paddingTop: Spacing.two, paddingBottom: Spacing.four, gap: 12 },
  notice: { flexDirection: "row", alignItems: "center", gap: Spacing.two, borderRadius: BorderRadius.md, padding: 12 },
  shop: {
    flexDirection: "row", alignItems: "center", gap: Spacing.two, paddingHorizontal: Spacing.three,
    paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth,
  },
  line: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: Spacing.three, paddingVertical: 12 },
  lineDivider: { borderTopWidth: StyleSheet.hairlineWidth },
  lineText: { flex: 1, gap: 2 },
  cardBody: { padding: Spacing.three, gap: Spacing.two },
  input: {
    borderWidth: StyleSheet.hairlineWidth, borderRadius: BorderRadius.md, paddingHorizontal: Spacing.three,
    paddingVertical: 12, ...TextStyles.body,
  },
  totalRow: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 12, marginTop: Spacing.one },
  bottomBar: { gap: Spacing.two, paddingHorizontal: Spacing.three, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth },
});
