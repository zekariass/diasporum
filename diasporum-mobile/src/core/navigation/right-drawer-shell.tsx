/**
 * RightDrawerShell — the shared right-side panel every feature drawer uses:
 * Modal + Animated.timing (260ms in / 220ms out), 320px panel (max 85%),
 * fading backdrop, safe-area padding — the same recipe as FeatureDrawer,
 * mirrored. Feature drawers only supply content (see the Drawer* building
 * blocks below for a consistent look).
 *
 * RightDrawerHost renders the currently registered feature drawer inside the
 * shell; it is mounted once by AppDrawers (and by tests that open drawers).
 */

import React, { useEffect, useState, type ComponentProps } from "react";
import {
  Animated,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";

import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { useNavigationDrawers, useRegisteredRightDrawer } from "./drawer-context";
import { blackAlpha, StaticColors } from '@/constants/theme';
import { isReduceMotionOn, motionDuration } from "@/hooks/use-reduce-motion";

const PANEL_WIDTH = 320;

type IconName = ComponentProps<typeof Ionicons>["name"];

export function RightDrawerShell({
  visible,
  onClose,
  children,
}: {
  visible: boolean;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const [mounted, setMounted] = useState(visible);
  const [slide] = useState(() => new Animated.Value(PANEL_WIDTH));

  useEffect(() => {
    if (visible) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setMounted(true);
      Animated.timing(slide, { toValue: 0, duration: motionDuration(260, isReduceMotionOn()), useNativeDriver: true }).start();
    } else {
      // Unmount only when the exit animation completes — re-opening mid-close
      // interrupts it (finished=false) and must keep the drawer mounted.
      Animated.timing(slide, { toValue: PANEL_WIDTH, duration: motionDuration(220, isReduceMotionOn()), useNativeDriver: true }).start(
        ({ finished }) => {
          if (finished) setMounted(false);
        },
      );
    }
  }, [visible, slide]);

  const backdropOpacity = slide.interpolate({
    inputRange: [0, PANEL_WIDTH],
    outputRange: [1, 0],
  });

  return (
    <Modal visible={mounted} transparent animationType="none" onRequestClose={onClose}>
      <View style={styles.root}>
        <Animated.View style={[styles.backdrop, { opacity: backdropOpacity }]}>
          <Pressable
            style={styles.fill}
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel="Close drawer"
          />
        </Animated.View>
        <Animated.View
          accessibilityViewIsModal
          style={[
            styles.panel,
            {
              backgroundColor: theme.background,
              borderLeftColor: theme.border,
              paddingTop: insets.top,
              paddingBottom: insets.bottom,
              transform: [{ translateX: slide }],
            },
          ]}
        >
          {children}
        </Animated.View>
      </View>
    </Modal>
  );
}

/** Renders the current feature's registered drawer when it is open. */
export function RightDrawerHost() {
  const { openDrawer, close } = useNavigationDrawers();
  const node = useRegisteredRightDrawer();
  return (
    <RightDrawerShell visible={openDrawer === "right" && node != null} onClose={close}>
      {node}
    </RightDrawerShell>
  );
}

// =================== content building blocks ===================

/** Drawer title row with an optional brand icon and the close button. */
export function DrawerHeader({ title, icon }: { title: string; icon?: IconName }) {
  
  const theme = useTheme();
  const { close } = useNavigationDrawers();
  return (
    <View style={[styles.head, { borderBottomColor: theme.border }]}>
      {icon ? (
        <View style={[styles.headIcon, { backgroundColor: theme.brandSubtle }]}>
          <Ionicons name={icon} size={18} color={theme.brand} />
        </View>
      ) : null}
      <ThemedText style={styles.headTitle} accessibilityRole="header" numberOfLines={1}>
        {title}
      </ThemedText>
      <Pressable
        onPress={close}
        hitSlop={10}
        accessibilityRole="button"
        accessibilityLabel={`Close ${title}`}
      >
        <Ionicons name="close" size={24} color={theme.text} />
      </Pressable>
    </View>
  );
}

/** Scrollable body for drawer sections. */
export function DrawerBody({ children }: { children: React.ReactNode }) {
  return (
    <ScrollView
      style={styles.body}
      contentContainerStyle={styles.bodyContent}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
    >
      {children}
    </ScrollView>
  );
}

export function DrawerSection({ title, children }: { title?: string; children: React.ReactNode }) {
  return (
    <View style={styles.section}>
      {title ? (
        <ThemedText style={styles.sectionTitle} themeColor="textSecondary">
          {title.toUpperCase()}
        </ThemedText>
      ) : null}
      {children}
    </View>
  );
}

/** Navigation / action row (FeatureDrawer item style). */
export function DrawerItem({
  label,
  icon,
  active = false,
  onPress,
}: {
  label: string;
  icon: IconName;
  active?: boolean;
  onPress: () => void;
}) {
  
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: active }}
      style={({ pressed }) => [
        styles.item,
        active && { backgroundColor: theme.brandSubtle },
        pressed && !active && styles.pressed,
      ]}
    >
      <View style={[styles.itemIcon, active && { backgroundColor: theme.brand }]}>
        <Ionicons name={icon} size={19} color={active ? theme.textOnBrand : theme.textSecondary} />
      </View>
      <ThemedText
        style={[styles.itemLabel, active && { color: theme.brand, fontWeight: "800" }]}
        numberOfLines={1}
      >
        {label}
      </ThemedText>
    </Pressable>
  );
}

/** Single-choice option row (filters / sorting). */
export function DrawerOption({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
  
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      style={({ pressed }) => [styles.option, pressed && styles.pressed]}
    >
      <ThemedText style={[styles.optionLabel, selected && { fontWeight: "800" }]} numberOfLines={2}>
        {label}
      </ThemedText>
      <Ionicons
        name={selected ? "radio-button-on" : "radio-button-off"}
        size={20}
        color={selected ? theme.brand : theme.textSecondary}
      />
    </Pressable>
  );
}

/** Sticky footer for filter drawers (e.g. Clear all + Show results). */
export function DrawerFooter({ children }: { children: React.ReactNode }) {
  const theme = useTheme();
  return <View style={[styles.footer, { borderTopColor: theme.border }]}>{children}</View>;
}

export function DrawerButton({
  label,
  onPress,
  variant = "primary",
  accessibilityLabel,
}: {
  label: string;
  onPress: () => void;
  variant?: "primary" | "secondary";
  accessibilityLabel?: string;
}) {
  
  const theme = useTheme();
  const primary = variant === "primary";
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      style={({ pressed }) => [
        styles.button,
        primary
          ? { backgroundColor: theme.brand }
          : { borderWidth: 1, borderColor: theme.border },
        pressed && styles.pressed,
      ]}
    >
      <ThemedText style={[styles.buttonText, { color: primary ? theme.textOnBrand : theme.text }]}>
        {label}
      </ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, flexDirection: "row", justifyContent: "flex-end" },
  backdrop: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: blackAlpha(0.4),
  },
  fill: { flex: 1 },
  panel: {
    width: PANEL_WIDTH,
    maxWidth: "85%",
    height: "100%",
    borderLeftWidth: StyleSheet.hairlineWidth,
    shadowColor: StaticColors.black,
    shadowOpacity: 0.2,
    shadowRadius: 16,
    shadowOffset: { width: -4, height: 0 },
    elevation: 10,
  },
  head: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.four,
    paddingBottom: Spacing.three,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  headTitle: { flex: 1, fontSize: 20, fontWeight: "800", lineHeight: 26 },
  body: { flex: 1 },
  bodyContent: { paddingBottom: Spacing.four },
  section: { paddingTop: Spacing.three },
  sectionTitle: {
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 0.8,
    paddingHorizontal: Spacing.four,
    paddingBottom: Spacing.one,
  },
  item: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    marginHorizontal: Spacing.two,
    paddingHorizontal: Spacing.two,
    paddingVertical: 10,
    borderRadius: BorderRadius.md,
  },
  itemIcon: { width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center" },
  itemLabel: { flex: 1, fontSize: 15, fontWeight: "600" },
  option: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    paddingHorizontal: Spacing.four,
    paddingVertical: 11,
  },
  optionLabel: { flex: 1, fontSize: 15 },
  pressed: { opacity: 0.65 },
  footer: {
    flexDirection: "row",
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.three,
    paddingBottom: Spacing.two,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  button: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    minHeight: 46,
    borderRadius: BorderRadius.full,
    paddingHorizontal: Spacing.three,
  },
  buttonText: { fontSize: 15, fontWeight: "800" },
});
