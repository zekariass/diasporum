/**
 * SectionTabs — a feature's own sections as a row of text tabs under its
 * header (Shop: Browse · Sell · Inbox · Profile; Dating: Discover · Matches ·
 * Messages · Profile). Same look as the Home feed modes: left aligned, ink
 * underline on the active tab, optional unread count.
 *
 * The app tab bar stays at the bottom of every screen; features never bring
 * a bottom bar of their own.
 *
 *  - `SectionTabs` + `items` — standalone, navigates with `router.navigate`.
 *  - `SectionTabButton` — one tab, also usable as an expo-router/ui
 *    `<TabTrigger asChild>` child (it accepts `isFocused` / `onPress`).
 */
import React from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type GestureResponderEvent,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { useRouter } from "expo-router";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { BorderRadius, Space } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import { haptic } from "@/shared/utils/haptics";

export interface SectionTabItem {
  key: string;
  label: string;
  href: string;
  badge?: number;
}

export interface SectionTabButtonProps {
  label: string;
  badge?: number;
  /** Set by `<TabTrigger asChild>`. */
  isFocused?: boolean;
  /** Standalone use. */
  selected?: boolean;
  onPress?: (event: GestureResponderEvent) => void;
  accessibilityLabel?: string;
  /** Read after the label, e.g. "3 new". */
  accessibilityValue?: string;
  ref?: React.Ref<React.ComponentRef<typeof Pressable>>;
}

/** Other slot props a TabTrigger forwards (href, onLongPress…) are ignored. */
export function SectionTabButton(props: SectionTabButtonProps) {
  const { label, badge = 0, isFocused, selected, onPress, accessibilityLabel, accessibilityValue, ref } = props;
  const theme = useTheme();
  const active = !!(isFocused ?? selected);
  return (
    <Pressable
      ref={ref}
      onPress={(event) => {
        if (!active) haptic.selection();
        onPress?.(event);
      }}
      hitSlop={{ top: 6, bottom: 4, left: 8, right: 8 }}
      accessibilityRole="tab"
      accessibilityState={{ selected: active }}
      accessibilityLabel={
        accessibilityLabel ?? (badge > 0 ? `${label}, ${badge} unread` : label)
      }
      accessibilityValue={accessibilityValue ? { text: accessibilityValue } : undefined}
      style={({ pressed }) => [
        styles.tab,
        { borderBottomColor: active ? theme.text : "transparent" },
        pressed && styles.pressed,
      ]}
    >
      <ThemedText style={TextStyles.name} themeColor={active ? "text" : "textSecondary"}>
        {label}
      </ThemedText>
      {badge > 0 ? (
        <View style={[styles.badge, { backgroundColor: theme.brand }]}>
          <ThemedText style={[TextStyles.badge, { color: theme.textOnBrand }]}>
            {badge > 99 ? "99+" : badge}
          </ThemedText>
        </View>
      ) : null}
    </Pressable>
  );
}

/** The row container — also the `<TabList>` style for headless tabs. */
export function useSectionTabsStyle(): StyleProp<ViewStyle> {
  const theme = useTheme();
  return [
    styles.row,
    { borderBottomColor: theme.divider, backgroundColor: theme.background },
  ];
}

export function SectionTabs({
  items,
  active,
}: {
  items: readonly SectionTabItem[];
  active: string;
}) {
  const router = useRouter();
  const rowStyle = useSectionTabsStyle();
  return (
    <View style={rowStyle} accessibilityRole="tablist">
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.scroll}
      >
        {items.map((item) => (
          <SectionTabButton
            key={item.key}
            label={item.label}
            badge={item.badge}
            selected={item.key === active}
            onPress={() => {
              if (item.key !== active) router.navigate(item.href as never);
            }}
          />
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    justifyContent: "flex-start",
    alignItems: "flex-end",
    gap: Space.xl,
    minHeight: 40,
    paddingHorizontal: Space.lg,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  scroll: { gap: Space.xl, alignItems: "flex-end" },
  tab: {
    flexDirection: "row",
    alignItems: "center",
    gap: Space.xs,
    paddingBottom: Space.sm,
    borderBottomWidth: 2,
  },
  badge: {
    minWidth: 18,
    height: 18,
    paddingHorizontal: Space.xs,
    borderRadius: BorderRadius.full,
    alignItems: "center",
    justifyContent: "center",
  },
  pressed: { opacity: 0.6 },
});
