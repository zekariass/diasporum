/**
 * Header buttons shared by feature screens.
 *  - FeatureDrawerButton → opens the current feature's right drawer
 *    (`options-outline` for filters, `ellipsis-horizontal` for feature menus).
 *  - NavBackButton → back chevron for pushed feature screens.
 * Size/colors are overridable so they sit naturally on light, dark (hero) and
 * media headers. Headers carry no hamburger: every feature is reachable from
 * the tab bar or the Discover hub.
 */

import React, { type ComponentProps } from "react";
import { Pressable, StyleSheet, type StyleProp, type ViewStyle } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { useTheme } from "@/hooks/use-theme";
import { useNavigationDrawers } from "./drawer-context";
import { safeBackOrHome } from "./safe-back";

type IconName = ComponentProps<typeof Ionicons>["name"];

interface ButtonProps {
  color?: string;
  background?: string;
  size?: number;
  style?: StyleProp<ViewStyle>;
}

export function FeatureDrawerButton({
  icon = "options-outline",
  label,
  color,
  background,
  size = 22,
  style,
}: ButtonProps & { icon?: IconName; label: string }) {
  const theme = useTheme();
  const { openRight } = useNavigationDrawers();
  return (
    <Pressable
      onPress={openRight}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [
        styles.circle,
        { backgroundColor: background ?? theme.backgroundElement },
        pressed && styles.pressed,
        style,
      ]}
    >
      <Ionicons name={icon} size={size} color={color ?? theme.text} />
    </Pressable>
  );
}

/**
 * NavBackButton — circular back chevron for pushed feature screens. Goes
 * back in the stack; falls back to the Home tab when opened without history
 * (deep link, notification tap).
 */
export function NavBackButton({ color, background, size = 22, style }: ButtonProps) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={safeBackOrHome}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel="Go back"
      style={({ pressed }) => [
        styles.circle,
        { backgroundColor: background ?? theme.backgroundElement },
        pressed && styles.pressed,
        style,
      ]}
    >
      <Ionicons name="chevron-back" size={size} color={color ?? theme.text} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  circle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  pressed: { opacity: 0.7 },
});
