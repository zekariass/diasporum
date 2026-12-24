/**
 * ProductDetailScreen — concept "Product detail" (Figma 27:1934).
 * Route: /(app)/shop/product/[id]?market=
 * Round back / save / more buttons, a rounded gallery card, price and title,
 * fact pills, the seller card, options, description, delivery and reviews, with
 * "Message seller" and "Add to cart" pinned at the bottom. The more menu keeps
 * visit shop, view cart and report.
 */
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Image } from "expo-image";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { ThemedView } from "@/components/themed-view";
import { ThemedText } from "@/components/themed-text";
import { LoadingScreen } from "@/shared/components/loading-screen";
import { ErrorState } from "@/shared/components/error-state";
import {
  needsOptionSheet,
  OptionSheetField,
} from "@/shared/components/option-sheet";
import { ActionSheet } from "@/shared/components/social/action-sheet";
import { Avatar } from "@/shared/components/social/avatar";
import { ChoiceChip } from "@/shared/components/social/choice-chip";
import { Card, RoundIconButton } from "@/shared/components/concept-kit";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import { useSession } from "@/core/session/session-provider";
import { useTheme } from "@/hooks/use-theme";
import { createShopApi } from "../services/shop-api";
import { conditionLabel, formatMoney, SellerTypeBadge, ShopUnavailableState } from "../components/shop-ui";
import { isShopModuleUnavailable, shopActionErrorMessage } from "../utils/payment-labels";
import { ReviewList } from "../components/review-list";
import { ReportSheet } from "../components/report-sheet";
import { deliveryLine, dispatchLine, priceWord } from "../utils/delivery";
import { unavailableLabel, unavailableMessage } from "../utils/availability";
import { useResolvedMarketId } from "../services/use-market";
import type { ProductDetail } from "../types/shop-types";
import { appAlert } from "@/shared/components/alert-host";

const GALLERY_HEIGHT = 300;

export default function ProductDetailScreen() {
  const { id, market: marketParam } = useLocalSearchParams<{ id: string; market?: string }>();
  const router = useRouter();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { apiClient } = useSession();
  const api = useMemo(() => createShopApi(apiClient), [apiClient]);
  const { width } = useWindowDimensions();
  const galleryWidth = width - Spacing.three * 2;
  // A link without ?market= (e.g. a sponsored product) falls back to the buyer's own market.
  const { marketId: market, loading: marketLoading, error: marketError, reload: reloadMarket } =
    useResolvedMarketId(marketParam);

  const [product, setProduct] = useState<ProductDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [selectedVariant, setSelectedVariant] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [favourited, setFavourited] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [deliveryOpen, setDeliveryOpen] = useState(false);
  const [page, setPage] = useState(0);
  const loadReviews = useCallback(
    (cursor?: string) => api.productReviews(id!, cursor), [api, id]);

  const load = useCallback(async () => {
    if (!id || !market) return;
    try {
      const detail = await api.product(id, market);
      setProduct(detail);
      setFavourited(detail.favourited);
      // Start on something that can be bought.
      setSelectedVariant((detail.variants.find((v) => v.available) ?? detail.variants[0])?.id ?? null);
      setError(null);
      setUnavailable(false);
    } catch (cause) {
      if (isShopModuleUnavailable(cause)) {
        setUnavailable(true);
        setError(null);
      } else {
        setError(shopActionErrorMessage(cause, "Could not load this item."));
      }
    } finally {
      setLoading(false);
    }
  }, [api, id, market]);

  useEffect(() => { queueMicrotask(() => { setLoading(true); void load(); }); }, [load]);

  const variant = product?.variants.find((v) => v.id === selectedVariant) ?? product?.variants[0];

  const addToCart = useCallback(async () => {
    if (!variant || !market || product?.marketAvailability?.purchasable === false) return;
    setAdding(true);
    try {
      await api.addToCart(variant.id, 1, market);
      appAlert("Added to cart", undefined, [
        { text: "Keep browsing", style: "cancel" },
        { text: "View cart", onPress: () => router.push("/(app)/shop/cart" as never) },
      ]);
    } catch (cause) {
      appAlert("Could not add to cart", shopActionErrorMessage(cause, "Please try again."));
    } finally {
      setAdding(false);
    }
  }, [api, variant, router, market, product]);

  const toggleFavourite = useCallback(async () => {
    if (!product) return;
    const next = !favourited;
    setFavourited(next);
    try {
      if (next) await api.favourite(product.id); else await api.unfavourite(product.id);
    } catch {
      setFavourited(!next);
    }
  }, [api, product, favourited]);

  if (!market) {
    if (marketLoading) return <LoadingScreen />;
    return (
      <ThemedView style={styles.root}>
        <SafeAreaView style={styles.root}>
          <ErrorState
            message={marketError ? "We couldn't work out which country to show this item in. Try again." : "The shop isn't open in your country yet."}
            onRetry={() => void reloadMarket()} />
        </SafeAreaView>
      </ThemedView>
    );
  }
  if (loading) return <LoadingScreen />;
  if (unavailable) {
    return (
      <ThemedView style={styles.root}>
        <SafeAreaView style={styles.root}>
          <ShopUnavailableState />
        </SafeAreaView>
      </ThemedView>
    );
  }
  if (error || !product) {
    return (
      <ThemedView style={styles.root}>
        <SafeAreaView style={styles.root}>
          <ErrorState message={error ?? "Item not found"} onRetry={() => void load()} />
        </SafeAreaView>
      </ThemedView>
    );
  }

  const soldOut = !variant?.available;
  // The backend says whether this market can buy it at all (unpublished, no price, checkout closed, …).
  const availability = product.marketAvailability;
  const purchasable = availability?.purchasable !== false;
  const blocked = !purchasable || soldOut;
  const blockedLabel = !purchasable ? unavailableLabel(availability?.reason) : "Sold out";
  const { shop } = product;
  const openShop = () => router.push(`/(app)/shop/shop/${shop.shopId}?market=${market}` as never);
  const rating = shop.ratingAverage != null
    ? `${shop.ratingAverage.toFixed(1)} ★ (${shop.ratingCount})`
    : "No reviews yet";
  const sellerFacts = [rating, dispatchLine(product.shipping)].filter(Boolean).join(" · ");
  const facts = [product.category?.name, product.brand].filter(Boolean).join(" · ");
  // Condition first, then the seller's own tags — the concept's fact pills.
  const tags = [conditionLabel(product.condition), ...(product.tags ?? [])].filter(Boolean);
  const messageSeller = () => router.push(`/(app)/shop/message?productId=${product.id}` as never);
  const optionsTitle = product.variantAxes.length === 1 ? product.variantAxes[0].label : "Options";
  const reaching = product.shipping.methods.filter((m) => m.shipsToMarket);

  return (
    <ThemedView style={styles.root}>
      <SafeAreaView style={styles.root} edges={["top", "left", "right"]}>
        <View style={styles.topBar}>
          <RoundIconButton icon="chevron-back" label="Back" onPress={() => router.back()} />
          <View style={styles.flex} />
          <RoundIconButton
            icon={favourited ? "heart" : "heart-outline"}
            label={favourited ? "Remove from favourites" : "Add to favourites"}
            onPress={() => void toggleFavourite()}
            color={favourited ? theme.like : undefined}
          />
          <RoundIconButton icon="ellipsis-horizontal" label="More options" onPress={() => setMenuOpen(true)} />
        </View>

        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          <View style={[styles.gallery, { backgroundColor: theme.categoryShopSubtle }]}>
            <ScrollView
              horizontal
              pagingEnabled
              showsHorizontalScrollIndicator={false}
              onMomentumScrollEnd={(event) => setPage(Math.round(event.nativeEvent.contentOffset.x / galleryWidth))}
            >
              {product.media.length > 0 ? product.media.map((image) => (
                <Image transition={150} key={image.mediaId} source={{ uri: image.url ?? undefined }}
                  accessibilityLabel={image.altText ?? product.name}
                  style={{ width: galleryWidth, height: GALLERY_HEIGHT }} />
              )) : (
                <View style={[styles.noImage, { width: galleryWidth }]}>
                  <Ionicons name="image-outline" size={48} color={theme.categoryShop} />
                </View>
              )}
            </ScrollView>
            {product.media.length > 1 ? (
              <View style={styles.dots} pointerEvents="none">
                {product.media.map((image, index) => (
                  <View key={image.mediaId}
                    style={[styles.dot, index === page
                      ? [styles.dotActive, { backgroundColor: theme.brand }]
                      : { backgroundColor: theme.staticWhite }]} />
                ))}
              </View>
            ) : null}
          </View>

          <View style={styles.info}>
            <View style={styles.titleBlock}>
              <ThemedText style={TextStyles.largeTitle}>{formatMoney(variant?.price)}</ThemedText>
              <ThemedText style={TextStyles.headline} accessibilityRole="header">{product.name}</ThemedText>
              {facts ? (
                <ThemedText style={TextStyles.caption} themeColor="textSecondary">{facts}</ThemedText>
              ) : null}
            </View>

            {tags.length > 0 ? (
              <View style={styles.chipWrap}>
                {tags.map((tag) => (
                  <View key={tag} style={[styles.tag, { backgroundColor: theme.canvas, borderColor: theme.borderDefault }]}>
                    <ThemedText style={TextStyles.labelSmall}>{tag}</ThemedText>
                  </View>
                ))}
              </View>
            ) : null}

            <Card onPress={openShop} accessibilityLabel={`Visit ${shop.shopName}`} style={styles.seller}>
              {shop.logoUrl ? (
                <Image transition={150} source={{ uri: shop.logoUrl }} style={styles.logo} />
              ) : (
                <Avatar name={shop.shopName} size={40} />
              )}
              <View style={styles.flex}>
                <View style={styles.sellerName}>
                  <ThemedText style={TextStyles.name} numberOfLines={1}>{shop.shopName}</ThemedText>
                  <SellerTypeBadge sellerType={shop.sellerType} verificationStatus={shop.sellerVerificationStatus} />
                </View>
                <ThemedText style={TextStyles.caption} themeColor="textSecondary">{sellerFacts}</ThemedText>
              </View>
              <Ionicons name="chevron-forward" size={18} color={theme.textSecondary} />
            </Card>

            {product.variants.length > 1 ? (
              <View style={styles.options}>
                <ThemedText style={TextStyles.overline} themeColor="textSecondary">
                  {optionsTitle.toUpperCase()}
                </ThemedText>
                {needsOptionSheet(product.variants.length) ? (
                  <OptionSheetField
                    title={optionsTitle}
                    options={product.variants.map((v) => ({
                      id: v.id,
                      label: `${v.label}${v.available ? "" : " (sold out)"}`,
                    }))}
                    value={variant?.id ?? null}
                    onChange={(next) => {
                      if (next != null) setSelectedVariant(next);
                    }}
                    clearable={false}
                  />
                ) : (
                  <View style={styles.chipWrap}>
                    {product.variants.map((v) => (
                      <ChoiceChip
                        key={v.id}
                        label={v.available ? v.label : `${v.label} (sold out)`}
                        selected={v.id === variant?.id}
                        disabled={!v.available}
                        onPress={() => setSelectedVariant(v.id)}
                      />
                    ))}
                  </View>
                )}
              </View>
            ) : null}

            {!purchasable ? (
              <View accessibilityRole="alert" style={[styles.notice, { backgroundColor: theme.errorSurface }]}>
                <Ionicons name="alert-circle-outline" size={18} color={theme.error} />
                <ThemedText style={[TextStyles.caption, styles.flex, { color: theme.error }]}>
                  {unavailableMessage(availability?.reason)}
                </ThemedText>
              </View>
            ) : null}

            {product.description ? (
              <ThemedText style={TextStyles.body} themeColor="textSecondary">{product.description}</ThemedText>
            ) : null}

            <Card>
              <Pressable
                onPress={() => setDeliveryOpen((open) => !open)}
                disabled={reaching.length === 0}
                accessibilityRole="button"
                accessibilityLabel="Delivery"
                accessibilityState={{ expanded: deliveryOpen }}
                style={styles.row}
              >
                <View style={[styles.rowIcon, { backgroundColor: theme.surface }]}>
                  <Ionicons name="cube-outline" size={20} color={theme.textPrimary} />
                </View>
                <ThemedText style={TextStyles.name}>Delivery</ThemedText>
                <ThemedText style={[TextStyles.secondary, styles.rowValue]} themeColor="textSecondary" numberOfLines={1}>
                  {deliveryLine(product.shipping)}
                </ThemedText>
                {reaching.length > 0 ? (
                  <Ionicons name={deliveryOpen ? "chevron-up" : "chevron-down"} size={18} color={theme.textSecondary} />
                ) : null}
              </Pressable>
              {deliveryOpen ? (
                <View style={[styles.methods, { borderTopColor: theme.borderSubtle }]}>
                  {reaching.map((m) => (
                    <View key={m.name} style={styles.method}>
                      <ThemedText style={[TextStyles.secondary, styles.flex]}>{m.name}</ThemedText>
                      <ThemedText style={TextStyles.secondary} themeColor="textSecondary">{priceWord(m.price)}</ThemedText>
                    </View>
                  ))}
                  <ThemedText style={TextStyles.caption} themeColor="textSecondary">
                    The exact cost is confirmed for your address at checkout.
                  </ThemedText>
                </View>
              ) : null}
            </Card>

            <ReviewList loadPage={loadReviews} />
          </View>
        </ScrollView>

        <View style={[styles.bottomBar, {
          backgroundColor: theme.canvas, borderTopColor: theme.borderSubtle,
          paddingBottom: Math.max(insets.bottom, Spacing.two),
        }]}>
          <RoundIconButton icon="chatbubble-outline" label="Message seller" size={48} onPress={messageSeller} />
          <Pressable
            onPress={() => void addToCart()}
            disabled={blocked || adding}
            accessibilityRole="button"
            accessibilityLabel={blocked ? blockedLabel : "Add to cart"}
            accessibilityState={{ disabled: blocked, busy: adding }}
            style={({ pressed }) => [
              styles.add,
              { backgroundColor: blocked ? theme.selected : theme.brand, opacity: pressed ? 0.9 : 1 },
            ]}
          >
            {adding ? (
              <ActivityIndicator size="small" color={theme.textOnBrand} />
            ) : (
              <>
                <Ionicons name="bag-handle-outline" size={18} color={blocked ? theme.textSecondary : theme.textOnBrand} />
                <ThemedText style={TextStyles.button} themeColor={blocked ? "textSecondary" : "textOnBrand"}>
                  {blocked ? blockedLabel : "Add to cart"}
                </ThemedText>
              </>
            )}
          </Pressable>
        </View>
      </SafeAreaView>

      <ActionSheet
        visible={menuOpen}
        onClose={() => setMenuOpen(false)}
        groups={[
          [
            { key: "message", label: "Message seller", icon: "chatbubble-ellipses-outline", onPress: messageSeller },
            { key: "shop", label: "Visit shop", icon: "storefront-outline", onPress: openShop },
            { key: "cart", label: "View cart", icon: "cart-outline",
              onPress: () => router.push("/(app)/shop/cart" as never) },
          ],
          [{ key: "report", label: "Report item", icon: "flag-outline", onPress: () => setReporting(true) }],
        ]}
      />
      <ReportSheet visible={reporting} title="Report this item" onClose={() => setReporting(false)}
        onSubmit={(input) => api.reportProduct(product.id, input)} />
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  topBar: {
    flexDirection: "row", alignItems: "center", gap: Spacing.two,
    paddingHorizontal: Spacing.three, paddingTop: Spacing.two, paddingBottom: Spacing.three,
  },
  scroll: { paddingBottom: Spacing.four },
  gallery: { marginHorizontal: Spacing.three, borderRadius: BorderRadius.xl, overflow: "hidden" },
  noImage: { height: GALLERY_HEIGHT, alignItems: "center", justifyContent: "center" },
  dots: { position: "absolute", bottom: 14, alignSelf: "center", flexDirection: "row", alignItems: "center", gap: 6 },
  dot: { width: 6, height: 6, borderRadius: 3, opacity: 0.8 },
  dotActive: { width: 16, opacity: 1 },
  info: { paddingHorizontal: Spacing.three, paddingTop: Spacing.three, gap: Spacing.three },
  titleBlock: { gap: Spacing.one },
  tag: {
    minHeight: 34, justifyContent: "center", paddingHorizontal: 14,
    borderRadius: BorderRadius.full, borderWidth: 1,
  },
  seller: { flexDirection: "row", alignItems: "center", gap: 12, padding: 12 },
  logo: { width: 40, height: 40, borderRadius: 20 },
  sellerName: { flexDirection: "row", alignItems: "center", gap: 6 },
  options: { gap: Spacing.two },
  notice: { flexDirection: "row", alignItems: "center", gap: Spacing.two, padding: 12, borderRadius: BorderRadius.md },
  chipWrap: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.two },
  row: { flexDirection: "row", alignItems: "center", gap: 12, padding: 12 },
  rowIcon: { width: 36, height: 36, borderRadius: BorderRadius.sm, alignItems: "center", justifyContent: "center" },
  rowValue: { flex: 1, textAlign: "right" },
  methods: {
    gap: Spacing.two, paddingHorizontal: 12, paddingVertical: 12, borderTopWidth: StyleSheet.hairlineWidth,
  },
  method: { flexDirection: "row", gap: 12 },
  bottomBar: {
    flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: Spacing.three,
    paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth,
  },
  add: {
    flex: 1, minHeight: 52, flexDirection: "row", gap: Spacing.two, borderRadius: BorderRadius.full,
    alignItems: "center", justifyContent: "center",
  },
});
