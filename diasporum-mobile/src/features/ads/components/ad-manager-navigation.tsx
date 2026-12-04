/**
 * Ad Manager frame and bottom navigation, following the supplied flow design
 * while using Diasporum's purple brand theme and existing safe-area patterns.
 */

import React from "react";
import { Pressable, ScrollView, StyleSheet, View, type ViewStyle } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import type { IconName } from "./ads-ui";
import { StaticColors } from '@/constants/theme';

export type AdManagerTab = "home" | "campaigns" | "analytics" | "more";

interface TabItem {
  key: AdManagerTab;
  label: string;
  icon: IconName;
  activeIcon: IconName;
  route: string;
}

const ITEMS: TabItem[] = [
  { key: "home", label: "Home", icon: "home-outline", activeIcon: "home", route: "/(app)/ads" },
  {
    key: "campaigns",
    label: "Campaigns",
    icon: "megaphone-outline",
    activeIcon: "megaphone",
    route: "/(app)/ads/campaigns",
  },
  {
    key: "analytics",
    label: "Analytics",
    icon: "stats-chart-outline",
    activeIcon: "stats-chart",
    route: "/(app)/ads/analytics",
  },
  { key: "more", label: "More", icon: "menu-outline", activeIcon: "menu", route: "/(app)/ads/more" },
];

export function AdManagerBottomNavigation({ active }: { active: AdManagerTab }) {
  const theme = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();

  // Two items left of Create, two right of it — matching the reference flow.
  const left = ITEMS.slice(0, 2);
  const right = ITEMS.slice(2);
  const renderItem = (item: TabItem) => {
    const selected = item.key === active;
    return (
      <Pressable
        key={item.key}
        onPress={() => {
          if (!selected) router.replace(item.route as never);
        }}
        accessibilityRole="tab"
        accessibilityState={{ selected }}
        accessibilityLabel={item.label}
        style={({ pressed }) => [styles.navItem, pressed && styles.pressed]}
      >
        <Ionicons
          name={selected ? item.activeIcon : item.icon}
          size={22}
          color={selected ? theme.primary : theme.textSecondary}
        />
        <ThemedText
          style={[TextStyles.tabLabel, { color: selected ? theme.primary : theme.textSecondary }]}
          numberOfLines={1}
        >
          {item.label}
        </ThemedText>
      </Pressable>
    );
  };

  return (
    <View
      style={[
        styles.bottomBar,
        {
          backgroundColor: theme.background,
          borderTopColor: theme.border,
          paddingBottom: Math.max(insets.bottom, Spacing.two),
        },
      ]}
    >
      {left.map(renderItem)}
      <View style={styles.createSlot}>
        <Pressable
          onPress={() => router.push("/(app)/ads/campaigns/new" as never)}
          accessibilityRole="button"
          accessibilityLabel="Create campaign"
          style={({ pressed }) => [
            styles.createButton,
            { backgroundColor: pressed ? theme.primaryPressed : theme.primary },
          ]}
        >
          <Ionicons name="add" size={28} color={theme.textOnBrand} />
        </Pressable>
        <ThemedText style={[TextStyles.tabLabel, { color: theme.textSecondary }]}>Create</ThemedText>
      </View>
      {right.map(renderItem)}
    </View>
  );
}

export function AdManagerHeader({
  title,
  subtitle,
  right,
}: {
  title: string;
  subtitle?: string;
  right?: React.ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const theme = useTheme();
  return (
    <View
      style={[
        styles.header,
        {
          paddingTop: insets.top + Spacing.two,
          backgroundColor: theme.background,
          borderBottomColor: theme.border,
        },
      ]}
    >
      <View style={styles.headerText}>
        <ThemedText style={TextStyles.title} accessibilityRole="header" numberOfLines={1}>
          {title}
        </ThemedText>
        {subtitle ? (
          <ThemedText style={TextStyles.caption} themeColor="textSecondary" numberOfLines={1}>
            {subtitle}
          </ThemedText>
        ) : null}
      </View>
      {right ? <View style={styles.headerRight}>{right}</View> : null}
    </View>
  );
}

export function AdManagerFrame({
  active,
  title,
  subtitle,
  headerRight,
  children,
  contentStyle,
}: {
  active: AdManagerTab;
  title: string;
  subtitle?: string;
  headerRight?: React.ReactNode;
  children: React.ReactNode;
  contentStyle?: ViewStyle;
}) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.root, { backgroundColor: theme.background }]}>
      <AdManagerHeader title={title} subtitle={subtitle} right={headerRight} />
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[
          styles.content,
          { paddingBottom: insets.bottom + Spacing.four },
          contentStyle,
        ]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {children}
      </ScrollView>
      <AdManagerBottomNavigation active={active} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  scroll: { flex: 1 },
  header: {
    minHeight: 64,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: Spacing.three,
    paddingBottom: Spacing.two,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerText: { flex: 1, gap: 1 },
  headerRight: { flexDirection: "row", alignItems: "center", gap: Spacing.two },
  content: {
    padding: Spacing.three,
    gap: Spacing.three,
    width: "100%",
    maxWidth: 640,
    alignSelf: "center",
  },
  bottomBar: {
    minHeight: 66,
    flexDirection: "row",
    alignItems: "flex-start",
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 7,
    paddingHorizontal: Spacing.two,
  },
  navItem: {
    flex: 1,
    minHeight: 50,
    alignItems: "center",
    justifyContent: "center",
    gap: 2,
    borderRadius: BorderRadius.md,
  },
  createSlot: { flex: 1, alignItems: "center", gap: 2, marginTop: -22 },
  createButton: {
    width: 50,
    height: 50,
    borderRadius: 25,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: StaticColors.black,
    shadowOpacity: 0.18,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 5,
  },
  pressed: { opacity: 0.65 },
});
