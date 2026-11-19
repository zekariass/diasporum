/**
 * EventsHeader — shared large-title header for the events screens (saved,
 * my events, ticket wallet, orders, checkout): optional back chevron, a bold
 * left-aligned title with an optional subtitle, and optional right actions.
 */

import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { FeatureDrawerButton } from "@/core/navigation/nav-drawer-button";
import { Spacing } from "@/shared/theme/spacing";

export interface HeaderAction {
  key: string;
  icon: React.ComponentProps<typeof Ionicons>["name"];
  label: string;
  onPress: () => void;
}

export function EventsHeader({
  title,
  subtitle,
  onBack,
  actions = [],
}: {
  title: string;
  subtitle?: string;
  onBack?: () => void;
  actions?: HeaderAction[];
}) {
  const theme = useTheme();
  return (
    <View style={s.wrap}>
      <View style={s.topRow}>
        {onBack ? (
          <Pressable
            onPress={onBack}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Go back"
            style={[s.circle, { backgroundColor: theme.background, borderColor: theme.border }]}
          >
            <Ionicons name="chevron-back" size={22} color={theme.text} />
          </Pressable>
        ) : (
          <View />
        )}
        <View style={s.actions}>
          {actions.map((a) => (
            <Pressable
              key={a.key}
              onPress={a.onPress}
              hitSlop={6}
              accessibilityRole="button"
              accessibilityLabel={a.label}
              style={[s.actionPill, { backgroundColor: theme.background, borderColor: theme.border }]}
            >
              <Ionicons name={a.icon} size={16} color={theme.text} />
              <ThemedText style={s.actionText}>{a.label}</ThemedText>
            </Pressable>
          ))}
          {/* Events' feature drawer (registered in events/_layout) */}
          <FeatureDrawerButton
            icon="menu-outline"
            label="Events menu"
            background={theme.background}
            style={[s.menuButton, { borderColor: theme.border }]}
          />
        </View>
      </View>
      <ThemedText style={s.title} accessibilityRole="header" numberOfLines={2}>
        {title}
      </ThemedText>
      {subtitle ? (
        <ThemedText style={s.subtitle} themeColor="textSecondary" numberOfLines={2}>
          {subtitle}
        </ThemedText>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  wrap: {
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.two,
    paddingBottom: Spacing.two,
    gap: 4,
  },
  topRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    minHeight: 40,
  },
  circle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  actions: { flexDirection: "row", alignItems: "center", gap: Spacing.two },
  menuButton: { borderWidth: StyleSheet.hairlineWidth },
  actionPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  actionText: { fontSize: 13, fontWeight: "700", lineHeight: 16 },
  title: { fontSize: 30, fontWeight: "800", lineHeight: 36, marginTop: Spacing.two },
  subtitle: { fontSize: 15, lineHeight: 21 },
});
