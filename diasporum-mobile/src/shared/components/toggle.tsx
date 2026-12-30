/**
 * Figma toggle: a filled track with a white knob inside it, identical on both
 * platforms. The native Android switch draws a knob wider than its track, which
 * disappears into a light background.
 */
import React from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { useTheme } from "@/hooks/use-theme";

const TRACK_WIDTH = 51;
const TRACK_HEIGHT = 31;
const KNOB = 27;
const INSET = (TRACK_HEIGHT - KNOB) / 2;

export function Toggle({
  value,
  onValueChange,
  disabled = false,
  accessibilityLabel,
}: {
  value: boolean;
  onValueChange: (value: boolean) => void;
  disabled?: boolean;
  accessibilityLabel: string;
}) {
  const theme = useTheme();
  // Over the globe the brand colour is white itself.
  const knob = value && theme.brand === theme.staticWhite ? theme.textOnBrand : theme.staticWhite;
  return (
    <Pressable
      onPress={() => onValueChange(!value)}
      disabled={disabled}
      hitSlop={8}
      accessibilityRole="switch"
      accessibilityState={{ checked: value, disabled }}
      accessibilityLabel={accessibilityLabel}
      style={[
        styles.track,
        { backgroundColor: value ? theme.brand : theme.borderDefault },
        disabled && styles.disabled,
      ]}
    >
      <View
        style={[
          styles.knob,
          { backgroundColor: knob, alignSelf: value ? "flex-end" : "flex-start" },
        ]}
      />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  track: {
    width: TRACK_WIDTH,
    height: TRACK_HEIGHT,
    borderRadius: TRACK_HEIGHT / 2,
    padding: INSET,
    justifyContent: "center",
  },
  knob: { width: KNOB, height: KNOB, borderRadius: KNOB / 2, elevation: 2 },
  disabled: { opacity: 0.5 },
});
