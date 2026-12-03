/**
 * FeedControls — timeline mode tabs (For you / Following). Category filtering
 * moved to the CategoryFilterBar strip in v10.17.
 */
import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import type { FeedMode } from "../types/feed-types";

const MODES: { key: FeedMode; label: string }[] = [
  { key: "FOR_YOU", label: "For you" },
  { key: "FOLLOWING", label: "Following" },
];

/** Timeline mode tabs: For you (ranked) / Following. */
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
      style={[styles.modes, { borderBottomColor: theme.border }]}
      accessibilityRole="tablist"
    >
      {MODES.map((m) => {
        const active = m.key === mode;
        return (
          <Pressable
            key={m.key}
            onPress={() => onChange(m.key)}
            style={({ pressed }) => [styles.modeTab, pressed && styles.pressed]}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            accessibilityLabel={`${m.label} feed`}
          >
            <ThemedText
              style={[
                styles.modeText,
                { color: active ? theme.text : theme.textSecondary },
                active && styles.modeTextActive,
              ]}
            >
              {m.label}
            </ThemedText>
            <View
              style={[
                styles.modeUnderline,
                { backgroundColor: active ? theme.text : "transparent" },
              ]}
            />
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  modes: {
    flexDirection: "row",
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  modeTab: { flex: 1, alignItems: "center", paddingTop: 10 },
  modeText: { fontSize: 14, fontWeight: "600", lineHeight: 20 },
  modeTextActive: { fontWeight: "800" },
  modeUnderline: { height: 2, width: 36, borderRadius: 1, marginTop: 8 },
  pressed: { opacity: 0.7 },
});
