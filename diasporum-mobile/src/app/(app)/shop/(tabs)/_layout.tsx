/**
 * Shopping marketplace sections — one header (back, Shop, cart, menu) and a
 * row of section tabs (Browse · Sell · Inbox · Profile) above the screen,
 * the app's own tab bar below it. The marketplace no longer swaps in a
 * bottom bar of its own: the app tab bar is the same everywhere.
 */

import { Tabs, TabList, TabSlot, TabTrigger } from "expo-router/ui";
import { StyleSheet } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { ThemedView } from "@/components/themed-view";
import { AppTabBar } from "@/core/navigation/app-tab-bar";
import {
  SectionTabButton,
  useSectionTabsStyle,
} from "@/shared/components/section-tabs";
import { ShopHeader } from "@/features/shop/components/shop-header";
import { useShopUnread } from "@/features/shop/hooks/use-shop-unread";

export default function ShopTabsLayout() {
  const unread = useShopUnread();
  const sectionsStyle = useSectionTabsStyle();

  return (
    <ThemedView style={styles.root}>
      <SafeAreaView style={styles.root} edges={["top", "left", "right"]}>
        <ShopHeader />
        <Tabs style={styles.root}>
          <TabList style={sectionsStyle}>
            <TabTrigger name="browse" href="/shop/browse" asChild>
              <SectionTabButton label="Browse" />
            </TabTrigger>
            <TabTrigger name="sell" href="/shop/sell" asChild>
              <SectionTabButton label="Sell" />
            </TabTrigger>
            <TabTrigger name="inbox" href="/shop/inbox" asChild>
              <SectionTabButton label="Inbox" badge={unread} />
            </TabTrigger>
            <TabTrigger name="profile" href="/shop/profile" asChild>
              <SectionTabButton label="Profile" />
            </TabTrigger>
          </TabList>
          <TabSlot />
        </Tabs>
      </SafeAreaView>
      <AppTabBar active="discover" />
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
});
