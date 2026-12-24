/**
 * ShopHeader — the marketplace's one header, shared by Browse, Sell, Inbox
 * and Profile: back, "Shop", the cart (with its item count) and the shop
 * menu (filters on Browse; unread dot for marketplace messages).
 * Rendered by shop/(tabs)/_layout above the section tabs.
 */
import React, { useCallback, useMemo, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { useSession } from "@/core/session/session-provider";
import { useNavigationDrawers } from "@/core/navigation/drawer-context";
import { NavBackButton } from "@/core/navigation/nav-drawer-button";
import { BorderRadius, Space } from "@/shared/theme/spacing";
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
      <NavBackButton background="transparent" />
      <ThemedText style={[TextStyles.title, styles.title]} accessibilityRole="header">
        Shop
      </ThemedText>
      <Pressable
        onPress={() => router.push("/(app)/shop/cart" as never)}
        accessibilityRole="button"
        accessibilityLabel={cartCount > 0 ? `Cart, ${cartCount} items` : "Cart"}
        style={({ pressed }) => [styles.iconBtn, pressed && styles.pressed]}
      >
        <Ionicons name="cart-outline" size={22} color={theme.text} />
        {cartCount > 0 ? (
          <View style={[styles.badge, { backgroundColor: theme.brand }]}>
            <ThemedText style={[TextStyles.badge, { color: theme.textOnBrand }]}>
              {cartCount > 99 ? "99+" : cartCount}
            </ThemedText>
          </View>
        ) : null}
      </Pressable>
      <Pressable
        onPress={openRight}
        accessibilityRole="button"
        accessibilityLabel={
          unread > 0
            ? `Filters and shop menu, ${unread} unread messages`
            : "Filters and shop menu"
        }
        style={({ pressed }) => [styles.iconBtn, pressed && styles.pressed]}
      >
        <Ionicons name="options-outline" size={22} color={theme.text} />
        {unread > 0 ? <View style={[styles.dot, { backgroundColor: theme.brand }]} /> : null}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 52,
    paddingLeft: Space.sm,
    paddingRight: Space.sm,
    gap: Space.xs,
  },
  title: { flex: 1 },
  iconBtn: { minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center" },
  pressed: { opacity: 0.6 },
  badge: {
    position: "absolute",
    top: 4,
    right: 2,
    minWidth: 16,
    height: 16,
    borderRadius: BorderRadius.full,
    paddingHorizontal: 3,
    alignItems: "center",
    justifyContent: "center",
  },
  dot: { position: "absolute", top: 10, right: 9, width: 8, height: 8, borderRadius: 4 },
});
