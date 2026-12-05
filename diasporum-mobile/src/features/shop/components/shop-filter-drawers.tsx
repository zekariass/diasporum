/**
 * ShopRightDrawer — the Shopping marketplace's right drawer (inside the
 * shared RightDrawerShell). Merges the two former local drawers (left
 * "Categories", right "Sort & filter") into one:
 *  - on Browse (`discovery`): category, sort and condition as one draft,
 *    applied with "Show items";
 *  - the shop menu (Wishlist, Cart, My orders, Seller dashboard).
 * shop/_layout registers the menu-only form for every Shopping screen.
 */

import React, { useState, type ComponentProps } from "react";
import { usePathname, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { useNavigationDrawers } from "@/core/navigation/drawer-context";
import {
  DrawerBody,
  DrawerButton,
  DrawerFooter,
  DrawerHeader,
  DrawerItem,
  DrawerOption,
  DrawerSection,
} from "@/core/navigation/right-drawer-shell";
import { conditionLabel } from "./shop-ui";
import type { Category } from "../types/shop-types";

type IconName = ComponentProps<typeof Ionicons>["name"];

// Must match products.condition CHECK in V28.
const CONDITIONS = ["NEW", "LIKE_NEW", "USED_GOOD", "USED_FAIR", "REFURBISHED", "OTHER"];
const SORTS = [
  { key: "RELEVANCE", label: "Relevance" },
  { key: "NEWEST", label: "Newest" },
  { key: "POPULAR", label: "Popular" },
  { key: "PRICE_ASC", label: "Price ↑" },
  { key: "PRICE_DESC", label: "Price ↓" },
];

const MENU: { key: string; label: string; icon: IconName; route: string; prefix: string }[] = [
  { key: "wishlist", label: "Wishlist", icon: "heart-outline", route: "/(app)/shop/wishlist", prefix: "/shop/wishlist" },
  { key: "cart", label: "Cart", icon: "cart-outline", route: "/(app)/shop/cart", prefix: "/shop/cart" },
  { key: "orders", label: "My orders", icon: "receipt-outline", route: "/(app)/shop/orders", prefix: "/shop/orders" },
  { key: "sell", label: "Sell", icon: "add-circle-outline", route: "/(app)/shop/sell", prefix: "/shop/sell" },
  { key: "inbox", label: "Shop inbox", icon: "mail-outline", route: "/(app)/shop/inbox", prefix: "/shop/inbox" },
  { key: "seller", label: "Seller dashboard", icon: "storefront-outline", route: "/(app)/shop/seller", prefix: "/shop/seller" },
];

export interface ShopBrowseSelection {
  categoryId: string | null;
  sort: string;
  condition: string | null;
}

export interface ShopDrawerDiscovery {
  categories: Category[];
  selection: ShopBrowseSelection;
  onApply: (selection: ShopBrowseSelection) => void;
}

export const EMPTY_SHOP_SELECTION: ShopBrowseSelection = {
  categoryId: null,
  sort: "RELEVANCE",
  condition: null,
};

export function ShopRightDrawer({ discovery }: { discovery?: ShopDrawerDiscovery }) {
  const router = useRouter();
  const pathname = usePathname();
  const { close } = useNavigationDrawers();
  const [draft, setDraft] = useState<ShopBrowseSelection>(
    discovery?.selection ?? EMPTY_SHOP_SELECTION,
  );

  return (
    <>
      <DrawerHeader title="Shopping" icon="bag-outline" />
      <DrawerBody>
        {discovery ? (
          <>
            <DrawerSection title="Category">
              <DrawerOption
                label="All categories"
                selected={draft.categoryId === null}
                onPress={() => setDraft((d) => ({ ...d, categoryId: null }))}
              />
              {discovery.categories.map((c) => (
                <DrawerOption
                  key={c.id}
                  label={c.name}
                  selected={draft.categoryId === c.id}
                  onPress={() => setDraft((d) => ({ ...d, categoryId: c.id }))}
                />
              ))}
            </DrawerSection>
            <DrawerSection title="Sort by">
              {SORTS.map((option) => (
                <DrawerOption
                  key={option.key}
                  label={option.label}
                  selected={draft.sort === option.key}
                  onPress={() => setDraft((d) => ({ ...d, sort: option.key }))}
                />
              ))}
            </DrawerSection>
            <DrawerSection title="Condition">
              <DrawerOption
                label="Any condition"
                selected={draft.condition === null}
                onPress={() => setDraft((d) => ({ ...d, condition: null }))}
              />
              {CONDITIONS.map((c) => (
                <DrawerOption
                  key={c}
                  label={conditionLabel(c)}
                  selected={draft.condition === c}
                  onPress={() => setDraft((d) => ({ ...d, condition: c }))}
                />
              ))}
            </DrawerSection>
          </>
        ) : null}
        <DrawerSection title="Shop menu">
          {MENU.map((item) => (
            <DrawerItem
              key={item.key}
              label={item.label}
              icon={item.icon}
              active={pathname.startsWith(item.prefix)}
              onPress={() => {
                close();
                router.push(item.route as never);
              }}
            />
          ))}
        </DrawerSection>
      </DrawerBody>
      {discovery ? (
        <DrawerFooter>
          <DrawerButton
            label="Clear all"
            accessibilityLabel="Clear filters"
            variant="secondary"
            onPress={() => setDraft(EMPTY_SHOP_SELECTION)}
          />
          <DrawerButton
            label="Show items"
            accessibilityLabel="Apply filters"
            onPress={() => {
              discovery.onApply(draft);
              close();
            }}
          />
        </DrawerFooter>
      ) : null}
    </>
  );
}
