/**
 * Bottom tab navigator — labeled line icons, filled when
 * active, with a central rounded-square Create action.
 * Home, Discover, +Create, Inbox, Profile (Figma tab bar).
 * Events, Shop and Dating are reached from Discover; Ads from Profile.
 * Explore and the legacy Communities redirect stay routable but are not tab items.
 */

import { useState, type ComponentProps } from "react";
import { Tabs } from "expo-router";
import {
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  type ColorValue,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useTheme } from "@/hooks/use-theme";
import { CreateSheet } from "@/shared/components/create-sheet";
import { useActivity } from "@/features/notifications/hooks/use-activity";
import { useThemedStyles } from '@/hooks/use-themed-styles';
import type { ThemeTokens } from '@/constants/theme';
import { Fonts } from "@/constants/theme";
import { TextStyles } from "@/shared/theme/text-styles";
import { haptic } from "@/shared/utils/haptics";
import { t } from "@/core/i18n";

type IconName = ComponentProps<typeof Ionicons>["name"];

const TAB_ICONS: Record<string, { active: IconName; inactive: IconName }> = {
  index: { active: "home", inactive: "home-outline" },
  discover: { active: "compass", inactive: "compass-outline" },
  messages: {
    active: "chatbubble-ellipses",
    inactive: "chatbubble-ellipses-outline",
  },
  profile: { active: "person", inactive: "person-outline" },
};

function tabIcon(route: keyof typeof TAB_ICONS) {
  return function TabIcon({
    color,
    focused,
  }: {
    color: ColorValue;
    focused: boolean;
  }) {
    const icons = TAB_ICONS[route];
    return (
      <Ionicons
        name={focused ? icons.active : icons.inactive}
        size={24}
        color={typeof color === "string" ? color : undefined}
      />
    );
  };
}

export default function TabsLayout() {
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const [createOpen, setCreateOpen] = useState(false);
  const { messagesUnread } = useActivity();

  return (
    <>
      <Tabs
        screenListeners={{ tabPress: () => haptic.selection() }}
        screenOptions={{
          headerShown: false,
          tabBarActiveTintColor: theme.text,
          tabBarInactiveTintColor: theme.textSecondary,
          tabBarLabelStyle: styles.tabLabel,
          tabBarStyle: {
            backgroundColor: theme.background,
            borderTopColor: theme.border,
            borderTopWidth: StyleSheet.hairlineWidth,
            // Bar content + the system nav/gesture inset, so icons sit above it.
            height: 62 + insets.bottom,
            paddingTop: 6,
            paddingBottom: insets.bottom,
            ...Platform.select({
              android: { elevation: 0 },
              ios: { shadowOpacity: 0 },
            }),
          },
          tabBarItemStyle: styles.tabItem,
        }}
      >
        <Tabs.Screen
          name="index"
          options={{ title: t("tabs.home"), tabBarIcon: tabIcon("index") }}
        />
        <Tabs.Screen
          name="discover"
          options={{ title: t("tabs.discover"), tabBarIcon: tabIcon("discover") }}
        />
        <Tabs.Screen
          name="create"
          options={{
            title: t("tabs.create"),
            tabBarLabel: () => null,
            tabBarButton: () => (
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
                <Text style={[styles.tabLabel, { color: theme.textSecondary }]}>
                  {t("tabs.create")}
                </Text>
              </View>
            ),
          }}
        />
        <Tabs.Screen
          name="messages"
          options={{
            title: t("tabs.inbox"),
            tabBarIcon: tabIcon("messages"),
            tabBarBadge:
              messagesUnread > 0
                ? messagesUnread > 99
                  ? "99+"
                  : messagesUnread
                : undefined,
            tabBarBadgeStyle: styles.badge,
          }}
        />
        <Tabs.Screen
          name="profile"
          options={{ title: t("tabs.profile"), tabBarIcon: tabIcon("profile") }}
        />
        {/* Kept routable, hidden from the tab bar. Reels moved to /(app)/reels. */}
        <Tabs.Screen name="explore" options={{ href: null }} />
        <Tabs.Screen name="communities" options={{ href: null }} />
      </Tabs>
      <CreateSheet visible={createOpen} onClose={() => setCreateOpen(false)} />
    </>
  );
}

const createStyles = (theme: ThemeTokens) => StyleSheet.create({
  tabItem: { paddingVertical: 0 },
  badge: {
    backgroundColor: theme.brand,
    color: theme.textOnBrand,
    fontSize: 10,
    fontFamily: Fonts.bold,
  },
  tabLabel: { ...TextStyles.tabLabel, marginTop: 2 },
  // Top-aligned and 32 tall so the Create label sits on the same line as the
  // other tab labels (a centered 36pt button pushed it ~5pt lower).
  createWrap: { flex: 1, alignItems: "center", justifyContent: "flex-start" },
  createBtn: {
    width: 56,
    height: 32,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  createPressed: { opacity: 0.7, transform: [{ scale: 0.96 }] },
});
