/**
 * FeedControls — Figma "Feed modes": For you / Following / Latest, left aligned
 * under the header with an ink underline on the active one.
 */
import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { Space } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import type { FeedMode } from "../types/feed-types";
import { haptic } from "@/shared/utils/haptics";

const MODES: { key: FeedMode; label: string }[] = [
  { key: "FOR_YOU", label: "For you" },
  { key: "FOLLOWING", label: "Following" },
  { key: "LATEST", label: "Latest" },
];

export function FeedModeTabs({
  mode,
  onChange,
}: {
  mode: FeedMode;
  onChange: (m: FeedMode) => void;
}) {
  const theme = useTheme();
  return (
    <View
      style={[styles.modes, { borderBottomColor: theme.divider, backgroundColor: theme.background }]}
      accessibilityRole="tablist"
    >
      {MODES.map((m) => {
        const active = m.key === mode;
        return (
          <Pressable
            key={m.key}
            onPress={() => {
              if (!active) haptic.selection();
              onChange(m.key);
            }}
            hitSlop={{ top: 6, bottom: 4, left: 8, right: 8 }}
            style={({ pressed }) => [
              styles.tab,
              { borderBottomColor: active ? theme.text : "transparent" },
              pressed && styles.pressed,
            ]}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            accessibilityLabel={`${m.label} feed`}
          >
            <ThemedText style={TextStyles.name} themeColor={active ? "text" : "textSecondary"}>
              {m.label}
            </ThemedText>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  modes: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: Space.xl,
    minHeight: 40,
    paddingLeft: Space.lg,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  tab: { paddingBottom: Space.sm, borderBottomWidth: 2 },
  pressed: { opacity: 0.6 },
});
