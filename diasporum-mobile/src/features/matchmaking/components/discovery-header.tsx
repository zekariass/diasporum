/**
 * Dating discovery header (Figma "Dating — Discovery"): back, title, safety and
 * preferences, then the joined communities to discover in and the deck/grid
 * switch.
 */
import React from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";

import { ThemedText } from "@/components/themed-text";
import { safeBackOrHome } from "@/core/navigation/safe-back";
import { useTheme } from "@/hooks/use-theme";
import { ChoiceChip } from "@/shared/components/social/choice-chip";
import { Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import type { DatingCommunity } from "../utils/dating-communities";
import type { DiscoveryMode } from "./matchmaking-ui";

function IconButton({
  icon,
  label,
  onPress,
  selected,
  role = "button",
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
  selected?: boolean;
  role?: "button" | "tab";
}) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole={role}
      accessibilityLabel={label}
      accessibilityState={selected === undefined ? undefined : { selected }}
      style={({ pressed }) => [
        styles.icon,
        selected && { backgroundColor: theme.backgroundSelected },
        pressed && styles.pressed,
      ]}
    >
      <Ionicons name={icon} size={selected === undefined ? 22 : 16} color={theme.text} />
    </Pressable>
  );
}

export function DiscoveryHeader({
  mode,
  onModeChange,
  communities,
  selected,
  onToggleCommunity,
  notice,
}: {
  mode: DiscoveryMode;
  onModeChange: (mode: DiscoveryMode) => void;
  communities: DatingCommunity[];
  selected: string[];
  onToggleCommunity: (id: string) => void;
  notice?: string | null;
}) {
  const theme = useTheme();
  // Chosen communities first, so the current choice is visible without scrolling.
  const ordered = [...communities].sort(
    (a, b) => Number(selected.includes(b.id)) - Number(selected.includes(a.id)),
  );
  return (
    <View>
      <View style={styles.bar}>
        <IconButton icon="chevron-back" label="Back" onPress={safeBackOrHome} />
        <ThemedText style={[TextStyles.headline, styles.title]} accessibilityRole="header">
          Dating
        </ThemedText>
        <IconButton
          icon="shield-checkmark-outline"
          label="Safety and settings"
          onPress={() => router.push("/(app)/matchmaking/settings" as never)}
        />
        <IconButton
          icon="options-outline"
          label="Discovery preferences"
          onPress={() => router.push("/(app)/matchmaking/preferences" as never)}
        />
      </View>
      <View style={styles.labelRow}>
        <ThemedText style={[TextStyles.overline, styles.label]} themeColor="textSecondary">
          {communities.length > 0 ? "DISCOVER IN · YOUR JOINED COMMUNITIES" : ""}
        </ThemedText>
        <View style={styles.modes} accessibilityRole="tablist">
          <IconButton icon="albums-outline" label="Discover mode" role="tab"
            selected={mode === "swipe"} onPress={() => onModeChange("swipe")} />
          <IconButton icon="grid-outline" label="Browse mode" role="tab"
            selected={mode === "browse"} onPress={() => onModeChange("browse")} />
        </View>
      </View>
      {communities.length > 0 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.chips}
          contentContainerStyle={styles.chipRow}
        >
          {ordered.map((c) => {
            const on = selected.includes(c.id);
            return (
              <ChoiceChip
                key={c.id}
                label={c.name}
                icon={on ? "checkmark" : "add"}
                selected={on}
                accessibilityLabel={`Discover in ${c.name}`}
                onPress={() => onToggleCommunity(c.id)}
              />
            );
          })}
        </ScrollView>
      ) : null}
      {notice ? (
        <ThemedText style={[TextStyles.caption, styles.notice, { color: theme.danger }]} accessibilityRole="alert">
          {notice}
        </ThemedText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: "row", alignItems: "center", height: 52, paddingHorizontal: 4 },
  title: { flex: 1, textAlign: "center", paddingLeft: 44 },
  icon: { minWidth: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  pressed: { opacity: 0.6 },
  labelRow: { flexDirection: "row", alignItems: "center", paddingLeft: Spacing.three, paddingRight: 8 },
  label: { flex: 1 },
  modes: { flexDirection: "row" },
  chips: { flexGrow: 0, flexShrink: 0 },
  chipRow: { flexDirection: "row", alignItems: "center", gap: Spacing.two, paddingHorizontal: Spacing.three, paddingVertical: 4 },
  notice: { paddingHorizontal: Spacing.three },
});
