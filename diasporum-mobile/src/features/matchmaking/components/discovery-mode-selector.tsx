/**
 * DiscoveryModeSelector — the equal-width Discover/Browse segmented control
 * shown beneath the Dating header. The active option is a solid purple pill;
 * the inactive option rests on the track. Switching stays inside the
 * matchmaking section — it only changes how the discovery queue is browsed.
 */

import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { BorderRadius } from "@/shared/theme/spacing";
import type { DiscoveryMode } from "./matchmaking-ui";
import { StaticColors } from '@/constants/theme';

const OPTIONS: {
  key: DiscoveryMode;
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  accessibilityLabel: string;
}[] = [
  {
    key: "swipe",
    icon: "flame",
    label: "Discover",
    accessibilityLabel: "Discover mode",
  },
  {
    key: "browse",
    icon: "grid",
    label: "Browse",
    accessibilityLabel: "Browse mode",
  },
];

export function DiscoveryModeSelector({
  mode,
  onChange,
}: {
  mode: DiscoveryMode;
  onChange: (mode: DiscoveryMode) => void;
}) {
  const theme = useTheme();
  return (
    <View
      style={[
        styles.track,
        { backgroundColor: theme.backgroundElement, borderColor: theme.border },
      ]}
      accessibilityRole="tablist"
      accessibilityLabel="Discovery mode"
    >
      {OPTIONS.map((option) => {
        const active = mode === option.key;
        return (
          <Pressable
            key={option.key}
            onPress={() => onChange(option.key)}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            accessibilityLabel={option.accessibilityLabel}
            style={({ pressed }) => [
              styles.option,
              active && {
                backgroundColor: theme.primary,
                shadowColor: theme.primary,
              },
              pressed && { opacity: 0.8 },
            ]}
          >
            <Ionicons
              name={option.icon}
              size={16}
              color={active ? StaticColors.white : theme.text}
            />
            <ThemedText
              style={[
                styles.optionText,
                { color: active ? StaticColors.white : theme.text },
              ]}
            >
              {option.label}
            </ThemedText>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    flexDirection: "row",
    borderRadius: BorderRadius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 4,
    gap: 4,
  },
  option: {
    flex: 1,
    minHeight: 42,
    borderRadius: BorderRadius.md,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    shadowOpacity: 0.25,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 2,
  },
  optionText: { fontSize: 14, fontWeight: "700" },
});
