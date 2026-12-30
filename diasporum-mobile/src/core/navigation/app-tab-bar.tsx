/**
 * AppTabBar — the feed tab bar (Home / Discover / Create / Inbox / Profile)
 * rendered inside pushed screens that live outside `(tabs)`. Mirrors the
 * items, center Create action, Messages unread badge and styling of
 * `src/app/(app)/(tabs)/_layout.tsx`. Rendered in-flow at the bottom of the
 * screen's SafeAreaView so list content never sits underneath it.
 */
import React, { useState, type ComponentProps } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { useTheme } from "@/hooks/use-theme";
import { CreateSheet } from "@/shared/components/create-sheet";
import { useActivity } from "@/features/notifications/hooks/use-activity";
import { useThemedStyles } from '@/hooks/use-themed-styles';
import type { ThemeTokens } from '@/constants/theme';
import { Fonts } from "@/constants/theme";
import { TextStyles } from "@/shared/theme/text-styles";
import { haptic } from "@/shared/utils/haptics";
import { t, type TranslationKey } from "@/core/i18n";

type IconName = ComponentProps<typeof Ionicons>["name"];

export type AppTab = "home" | "discover" | "messages" | "profile";

/** Tab slots rendered left of the center Create action (order as in TABS). */
const LEFT_OF_CREATE = new Set<AppTab>(["home", "discover"]);

const TABS: {
  key: AppTab;
  label: TranslationKey;
  icon: IconName;
  iconActive: IconName;
  href: string;
}[] = [
  { key: "home", label: "tabs.home", icon: "home-outline", iconActive: "home", href: "/(app)/(tabs)" },
  {
    key: "discover",
    label: "tabs.discover",
    icon: "compass-outline",
    iconActive: "compass",
    href: "/(app)/(tabs)/discover",
  },
  {
    key: "messages",
    label: "tabs.inbox",
    icon: "chatbubble-ellipses-outline",
    iconActive: "chatbubble-ellipses",
    href: "/(app)/(tabs)/messages",
  },
  {
    key: "profile",
    label: "tabs.profile",
    icon: "person-outline",
    iconActive: "person",
    href: "/(app)/(tabs)/profile",
  },
];

/** `active` is optional — pushed screens highlight nothing when they are not a tab. */
export function AppTabBar({ active }: { active?: AppTab }) {
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const [createOpen, setCreateOpen] = useState(false);
  const { messagesUnread } = useActivity();

  const items = TABS;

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
          onPress={() => {
            haptic.light();
            setCreateOpen(true);
          }}
          accessibilityRole="button"
          accessibilityLabel={t("tabs.create")}
          style={({ pressed }) => [
            styles.createBtn,
            { backgroundColor: theme.backgroundElement },
            pressed && styles.createPressed,
          ]}
        >
          <Ionicons name="add" size={24} color={theme.text} />
        </Pressable>
        <Text style={[styles.createLabel, { color: theme.textSecondary }]}>{t("tabs.create")}</Text>
      </View>
      {items.filter((t) => !LEFT_OF_CREATE.has(t.key)).map((tab) => (
        <TabItem
          key={tab.key}
          tab={tab}
          active={active === tab.key}
          badge={tab.key === "messages" ? messagesUnread : 0}
        />
      ))}
      {/* Mounted only while open: most screens never open it. */}
      {createOpen ? (
        <CreateSheet visible onClose={() => setCreateOpen(false)} />
      ) : null}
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
    const label = t(tab.label);
    return (
      <Pressable
        onPress={() => {
          if (!isActive) haptic.selection();
          router.replace(tab.href as never);
        }}
        accessibilityRole="tab"
        accessibilityLabel={
          badge > 0 ? t("tabs.unreadLabel", { label, count: badge }) : label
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
        <Text style={[styles.tabLabel, { color }]} numberOfLines={1}>{label}</Text>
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
  // Icon/label offsets match the bottom-tabs item in (tabs)/_layout.tsx so the
  // bar does not jump when moving between a tab and a pushed section screen.
  tabItem: { flex: 1, alignItems: "center", paddingTop: 7 },
  tabLabel: { ...TextStyles.tabLabel, marginTop: 3 },
  createWrap: { flex: 1, alignItems: "center" },
  // 32 tall so the Create label lines up with the other tab labels.
  createBtn: {
    width: 56,
    height: 32,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  createLabel: { ...TextStyles.tabLabel, marginTop: 2 },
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
  badgeText: { color: theme.textOnBrand, fontSize: 9, fontFamily: Fonts.bold, lineHeight: 12 },
});
