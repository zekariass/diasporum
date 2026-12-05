/**
 * Shopping marketplace bottom tab navigator — the marketplace's own nav bar:
 * Feed (link to the app feed), Browse, Sell, Inbox (unread badge), Profile.
 * Styled like the dating section's custom bar: top-edge pill on the active
 * tab and a raised circular Sell button in the center.
 *
 * Browse hides it: that screen is the Figma "Shop — Discovery" and carries the
 * app's own tab bar, with Sell and Inbox in its drawer.
 */

import { Tabs, TabList, TabSlot, TabTrigger } from "expo-router/ui";
import { usePathname } from "expo-router";

import {
  ShopLinkButton,
  ShopSellButton,
  ShopTabButton,
  useShopTabBarStyle,
} from "@/features/shop/components/shop-bottom-nav";
import { useShopUnread } from "@/features/shop/hooks/use-shop-unread";

export default function ShopTabsLayout() {
  const tabBarStyle = useShopTabBarStyle();
  const unread = useShopUnread();
  const pathname = usePathname();
  const hidden = pathname === "/shop/browse";

  return (
    <Tabs>
      <TabSlot />
      <TabList style={[tabBarStyle, hidden && { display: "none" }]}>
        {/* Feed is a link out of the marketplace to the app's feed screen,
            not a marketplace tab — same pattern as dating's Messages button. */}
        <ShopLinkButton icon="newspaper-outline" label="Feed" href="/" />
        <TabTrigger name="browse" href="/shop/browse" asChild>
          <ShopTabButton icon="grid-outline" activeIcon="grid" label="Browse" />
        </TabTrigger>
        <TabTrigger name="sell" href="/shop/sell" asChild>
          <ShopSellButton />
        </TabTrigger>
        <TabTrigger name="inbox" href="/shop/inbox" asChild>
          <ShopTabButton
            icon="mail-outline"
            activeIcon="mail"
            label="Inbox"
            badge={unread}
          />
        </TabTrigger>
        <TabTrigger name="profile" href="/shop/profile" asChild>
          <ShopTabButton
            icon="person-outline"
            activeIcon="person"
            label="Profile"
          />
        </TabTrigger>
      </TabList>
    </Tabs>
  );
}
