/**
 * AppTabBar — the feed tab bar (Home / Market / Create / Messages / Profile)
 * rendered inside pushed screens that live outside `(tabs)`. Mirrors the
 * items, center Create action, Messages unread badge and styling of
 * `src/app/(app)/(tabs)/_layout.tsx`. Rendered in-flow at the bottom of the
 * screen's SafeAreaView so list content never sits underneath it.
 */
import React, { useState, type ComponentProps } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { useTheme } from "@/hooks/use-theme";
import { CreateSheet } from "@/shared/components/create-sheet";
import { useSession } from "@/core/session/session-provider";
import {
  isCommunityModuleEnabled,
  MARKET_MODULES,
} from "@/core/session/community-capabilities";
import { useActivity } from "@/features/notifications/hooks/use-activity";
import { useThemedStyles } from '@/hooks/use-themed-styles';
import type { ThemeTokens } from '@/constants/theme';

type IconName = ComponentProps<typeof Ionicons>["name"];

export type AppTab = "home" | "market" | "messages" | "profile";

/** Tab slots rendered left of the center Create action (order as in TABS). */
const LEFT_OF_CREATE = new Set<AppTab>(["home", "market"]);

const TABS: {
  key: AppTab;
  label: string;
  icon: IconName;
  iconActive: IconName;
  href: string;
}[] = [
  { key: "home", label: "Home", icon: "home-outline", iconActive: "home", href: "/(app)/(tabs)" },
  {
    key: "market",
    label: "Market",
    icon: "basket-outline",
    iconActive: "basket",
    href: "/(app)/(tabs)/market",
  },
  {
    key: "messages",
    label: "Messages",
    icon: "chatbubble-ellipses-outline",
    iconActive: "chatbubble-ellipses",
    href: "/(app)/(tabs)/messages",
  },
  {
    key: "profile",
    label: "Profile",
    icon: "person-outline",
    iconActive: "person",
    href: "/(app)/(tabs)/profile",
  },
];

/** `active` is optional — pushed screens highlight nothing when they are not a tab. */
export function AppTabBar({ active }: { active?: AppTab }) {
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { session } = useSession();
  const [createOpen, setCreateOpen] = useState(false);
  const marketEnabled = MARKET_MODULES.some((module) =>
    isCommunityModuleEnabled(session?.access, module),
  );
  const { messagesUnread } = useActivity();

  const items = TABS.filter(
    (tab) => tab.key !== "market" || marketEnabled,
  );

  return (
    <View
      style={[
        styles.bar,
        {
          backgroundColor: theme.background,
          borderTopColor: theme.border,
          height: 62 + insets.bottom,
          paddingBottom: insets.bottom,
        },
      ]}
    >
      {items.filter((t) => LEFT_OF_CREATE.has(t.key)).map((tab) => (
        <TabItem key={tab.key} tab={tab} active={active === tab.key} badge={0} />
      ))}
      <View style={styles.createWrap}>
        <Pressable
          onPress={() => setCreateOpen(true)}
          accessibilityRole="button"
          accessibilityLabel="Create"
          style={({ pressed }) => [
            styles.createBtn,
            { backgroundColor: theme.backgroundElement },
            pressed && styles.createPressed,
          ]}
        >
          <Ionicons name="add" size={24} color={theme.text} />
        </Pressable>
        <Text style={[styles.tabLabel, { color: theme.textSecondary }]}>Create</Text>
      </View>
      {items.filter((t) => !LEFT_OF_CREATE.has(t.key)).map((tab) => (
        <TabItem
          key={tab.key}
          tab={tab}
          active={active === tab.key}
          badge={tab.key === "messages" ? messagesUnread : 0}
        />
      ))}
      <CreateSheet visible={createOpen} onClose={() => setCreateOpen(false)} />
    </View>
  );

  function TabItem({
    tab,
    active: isActive,
    badge,
  }: {
    tab: (typeof TABS)[number];
    active: boolean;
    badge: number;
  }) {
    const color = isActive ? theme.text : theme.textSecondary;
    return (
      <Pressable
        onPress={() => router.replace(tab.href as never)}
        accessibilityRole="tab"
        accessibilityLabel={
          badge > 0 ? `${tab.label}, ${badge} unread` : tab.label
        }
        accessibilityState={{ selected: isActive }}
        style={styles.tabItem}
      >
        <View>
          <Ionicons name={isActive ? tab.iconActive : tab.icon} size={24} color={color} />
          {badge > 0 ? (
            <View style={styles.badge}>
              <Text style={styles.badgeText}>{badge > 99 ? "99+" : badge}</Text>
            </View>
          ) : null}
        </View>
        <Text style={[styles.tabLabel, { color }]}>{tab.label}</Text>
      </Pressable>
    );
  }
}

const createStyles = (theme: ThemeTokens) => StyleSheet.create({
  bar: {
    flexDirection: "row",
    alignItems: "flex-start",
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 6,
  },
  tabItem: { flex: 1, alignItems: "center" },
  tabLabel: { fontSize: 10, lineHeight: 13, fontWeight: "600", marginTop: 2 },
  createWrap: { flex: 1, alignItems: "center" },
  createBtn: {
    width: 56,
    height: 36,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  createPressed: { opacity: 0.7, transform: [{ scale: 0.96 }] },
  badge: {
    position: "absolute",
    top: -5,
    right: -10,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    paddingHorizontal: 4,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: theme.brand,
  },
  badgeText: { color: theme.textOnBrand, fontSize: 9, fontWeight: "800", lineHeight: 12 },
});
