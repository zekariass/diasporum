/**
 * Header triggers for the app drawers.
 *  - NavDrawerButton   → hamburger, opens the global FeatureDrawer (left).
 *  - FeatureDrawerButton → opens the current feature's right drawer
 *    (`options-outline` for filters, `menu-outline` for feature menus).
 * Both are drop-in additions to existing headers; size/colors are overridable
 * so they sit naturally on light, dark (hero) and media headers.
 */

import React, { type ComponentProps } from "react";
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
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

export function NavDrawerButton({ color, background, size = 24, style }: ButtonProps) {
  const theme = useTheme();
  const { openLeft } = useNavigationDrawers();
  return (
    <Pressable
      onPress={openLeft}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel="Open navigation menu"
      style={({ pressed }) => [
        styles.circle,
        { backgroundColor: background ?? theme.backgroundElement },
        pressed && styles.pressed,
        style,
      ]}
    >
      <Ionicons name="menu-outline" size={size} color={color ?? theme.text} />
    </Pressable>
  );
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

/**
 * NavBackCluster — leading pair for pushed feature index screens: back
 * chevron + global-nav hamburger side by side. Left cluster = app-level
 * navigation (back / switch feature); right side stays for feature actions.
 */
export function NavBackCluster({ color, background, size, style }: ButtonProps) {
  return (
    <View style={[styles.cluster, style]}>
      <NavBackButton color={color} background={background} size={size} />
      <NavDrawerButton color={color} background={background} size={size} />
    </View>
  );
}

/**
 * NavLeading — puts the hamburger in front of an existing header title
 * without restructuring the header: `<NavLeading><Title/></NavLeading>`.
 * `back` prepends a back chevron for pushed (non-tab) screens.
 */
export function NavLeading({
  children,
  back = false,
  style,
}: {
  children: React.ReactNode;
  back?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={[styles.leading, style]}>
      {back ? <NavBackButton /> : null}
      <NavDrawerButton />
      <View style={styles.leadingContent}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  cluster: { flexDirection: "row", alignItems: "center", gap: 8 },
  leading: { flexDirection: "row", alignItems: "center", gap: 12 },
  leadingContent: { flexShrink: 1 },
  circle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  pressed: { opacity: 0.7 },
});
