/** Figma "Segmented Control": equal segments on a filled track, the chosen one raised. */
import React from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { BorderRadius } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  const theme = useTheme();
  return (
    <View style={[styles.track, { backgroundColor: theme.backgroundSelected }]} accessibilityRole="tablist">
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <Pressable
            key={option.value}
            onPress={() => onChange(option.value)}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            accessibilityLabel={option.label}
            style={[styles.segment, selected && { backgroundColor: theme.surfaceRaised, elevation: 1 }]}
          >
            <ThemedText style={TextStyles.labelSmall} themeColor={selected ? "text" : "textSecondary"}>
              {option.label}
            </ThemedText>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  track: { flexDirection: "row", gap: 2, padding: 2, borderRadius: BorderRadius.md },
  segment: { flex: 1, minHeight: 32, alignItems: "center", justifyContent: "center", borderRadius: BorderRadius.sm },
});
