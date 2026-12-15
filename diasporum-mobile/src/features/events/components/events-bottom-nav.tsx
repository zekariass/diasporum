/**
 * EventsBottomNav — Eventbrite-style events tab bar pinned to the bottom
 * of the events screens: Discover / Saved / Create / Tickets / Account.
 * Rendered as a normal (non-absolute) child at the end of each screen's
 * SafeAreaView so list content always sits above it.
 */

import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";

import { Spacing } from "@/shared/theme/spacing";

export type EventsTab =
  | "discover"
  | "saved"
  | "tickets"
  | "account";

const TABS: {
  key: EventsTab;
  label: string;
  icon: React.ComponentProps<typeof Ionicons>["name"];
  iconActive: React.ComponentProps<typeof Ionicons>["name"];
  href: string;
}[] = [
  {
    key: "discover",
    label: "Discover",
    icon: "home-outline",
    iconActive: "home",
    href: "/(app)/events",
  },
  {
    key: "saved",
    label: "Saved",
    icon: "heart-outline",
    iconActive: "heart",
    href: "/(app)/events/saved",
  },
  {
    key: "tickets",
    label: "Tickets",
    icon: "ticket-outline",
    iconActive: "ticket",
    href: "/(app)/events/tickets",
  },
  {
    key: "account",
    label: "Account",
    icon: "person-outline",
    iconActive: "person",
    href: "/(app)/(tabs)/profile",
  },
];

function TabItem({
  tab,
  active,
  onPress,
}: {
  tab: (typeof TABS)[number];
  active: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="tab"
      accessibilityLabel={tab.label}
      accessibilityState={{ selected: active }}
      style={s.tab}
    >
      <Ionicons
        name={active ? tab.iconActive : tab.icon}
        size={22}
        color={active ? theme.brand : theme.textSecondary}
      />
      <ThemedText
        maxFontSizeMultiplier={1.2}
        style={[
          s.tabLabel,
          {
            color: active ? theme.brand : theme.textSecondary,
            fontWeight: active ? "700" : "500",
          },
        ]}
      >
        {tab.label}
      </ThemedText>
    </Pressable>
  );
}

/** `active` is omitted on screens reached from a header link (e.g. My events). */
export function EventsBottomNav({ active }: { active?: EventsTab }) {
  
  const theme = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();

  return (
    <View
      style={[
        s.bar,
        {
          borderTopColor: theme.border,
          backgroundColor: theme.background,
          paddingBottom: Math.max(insets.bottom, Spacing.two),
        },
      ]}
    >
      {TABS.slice(0, 2).map((tab) => (
        <TabItem key={tab.key} tab={tab} active={active === tab.key} onPress={() => router.replace(tab.href as never)} />
      ))}

      {/* Center create action — same pill treatment as the feed tab bar. */}
      <View style={s.createWrap}>
        <Pressable
          onPress={() => router.push("/(app)/events/create" as never)}
          accessibilityRole="button"
          accessibilityLabel="Create event"
          style={({ pressed }) => [
            s.createBtn,
            { backgroundColor: theme.backgroundElement },
            pressed && s.createPressed,
          ]}
        >
          <Ionicons name="add" size={24} color={theme.text} />
        </Pressable>
        <ThemedText maxFontSizeMultiplier={1.2} style={[s.tabLabel, { color: theme.textSecondary }]}>
          Create
        </ThemedText>
      </View>

      {TABS.slice(2).map((tab) => (
        <TabItem key={tab.key} tab={tab} active={active === tab.key} onPress={() => router.replace(tab.href as never)} />
      ))}
    </View>
  );
}

const s = StyleSheet.create({
  bar: {
    flexDirection: "row",
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: Spacing.two,
  },
  tab: { flex: 1, alignItems: "center", justifyContent: "center", gap: 2, minHeight: 44 },
  tabLabel: { fontSize: 11 },
  createWrap: { flex: 1, alignItems: "center", gap: 2 },
  createBtn: {
    width: 56,
    height: 36,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  createPressed: { opacity: 0.7, transform: [{ scale: 0.96 }] },
});
