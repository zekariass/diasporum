/**
 * ShopHeader — the marketplace's one header, shared by Browse, Sell, Messages
 * and Account: back, "Shop", the cart (with its item count) and the shop menu
 * (unread dot for marketplace messages). Rendered by shop/(tabs)/_layout above
 * the section switcher.
 */
import React, { useCallback, useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { useSession } from "@/core/session/session-provider";
import { useNavigationDrawers } from "@/core/navigation/drawer-context";
import { safeBackOrHome } from "@/core/navigation/safe-back";
import { RoundIconButton } from "@/shared/components/concept-kit";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import { createShopApi } from "../services/shop-api";
import { useShopUnread } from "../hooks/use-shop-unread";

export function ShopHeader() {
  const theme = useTheme();
  const router = useRouter();
  const { apiClient } = useSession();
  const api = useMemo(() => createShopApi(apiClient), [apiClient]);
  const { openRight } = useNavigationDrawers();
  const unread = useShopUnread();
  const [cartCount, setCartCount] = useState(0);

  useFocusEffect(
    useCallback(() => {
      let live = true;
      api
        .cartCount()
        .then((r) => {
          if (live) setCartCount(r.count ?? 0);
        })
        .catch(() => {});
      return () => {
        live = false;
      };
    }, [api]),
  );

  return (
    <View style={styles.row}>
      <RoundIconButton icon="chevron-back" label="Go back" onPress={safeBackOrHome} />
      <ThemedText style={[TextStyles.title, styles.title]} accessibilityRole="header" numberOfLines={1}>
        Shop
      </ThemedText>
      <View>
        <RoundIconButton
          icon="bag-handle-outline"
          label={cartCount > 0 ? `Cart, ${cartCount} items` : "Cart"}
          onPress={() => router.push("/(app)/shop/cart" as never)}
        />
        {cartCount > 0 ? (
          <View pointerEvents="none" style={[styles.count, { backgroundColor: theme.brand, borderColor: theme.canvas }]}>
            <ThemedText style={TextStyles.badge} themeColor="textOnBrand">
              {cartCount > 99 ? "99+" : cartCount}
            </ThemedText>
          </View>
        ) : null}
      </View>
      <RoundIconButton
        icon="ellipsis-horizontal"
        label={unread > 0 ? `Shop menu, ${unread} unread messages` : "Shop menu"}
        badge={unread > 0}
        onPress={openRight}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.two,
    paddingBottom: Spacing.three,
  },
  title: { flex: 1 },
  count: {
    position: "absolute",
    top: -2,
    right: -2,
    minWidth: 20,
    height: 20,
    paddingHorizontal: Spacing.one,
    borderRadius: BorderRadius.full,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
  },
});
