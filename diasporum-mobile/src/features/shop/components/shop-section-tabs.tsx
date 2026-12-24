/**
 * The Shop's section switcher (Browse · Sell · Messages · Account) as a segmented
 * control: equal segments in a rounded track, the active one raised as a pill.
 * `ShopSegment` works as an expo-router/ui `<TabTrigger asChild>` child (it
 * accepts `isFocused` / `onPress`); `useShopSegmentsStyle` styles the `<TabList>`.
 */
import React from "react";
import { Pressable, StyleSheet, View, type GestureResponderEvent, type StyleProp, type ViewStyle } from "react-native";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { BorderRadius, Elevation, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import { haptic } from "@/shared/utils/haptics";

export function ShopSegment({
  label,
  badge = 0,
  isFocused,
  onPress,
  ref,
}: {
  label: string;
  /** Unread count shown after the label. */
  badge?: number;
  /** Set by `<TabTrigger asChild>`. */
  isFocused?: boolean;
  onPress?: (event: GestureResponderEvent) => void;
  ref?: React.Ref<React.ComponentRef<typeof Pressable>>;
}) {
  const theme = useTheme();
  const active = !!isFocused;
  return (
    <Pressable
      ref={ref}
      onPress={(event) => {
        if (!active) haptic.selection();
        onPress?.(event);
      }}
      accessibilityRole="tab"
      accessibilityState={{ selected: active }}
      accessibilityLabel={badge > 0 ? `${label}, ${badge} unread` : label}
      style={({ pressed }) => [
        styles.segment,
        active && [styles.active, { backgroundColor: theme.surfaceRaised }],
        pressed && !active && styles.pressed,
      ]}
    >
      <ThemedText style={TextStyles.labelSmall} themeColor={active ? "textPrimary" : "textSecondary"} numberOfLines={1}>
        {label}
      </ThemedText>
      {badge > 0 ? (
        <View style={[styles.badge, { backgroundColor: theme.brand }]}>
          <ThemedText style={TextStyles.badge} themeColor="textOnBrand">
            {badge > 99 ? "99+" : badge}
          </ThemedText>
        </View>
      ) : null}
    </Pressable>
  );
}

/** The track behind the segments — the `<TabList>` style. */
export function useShopSegmentsStyle(): StyleProp<ViewStyle> {
  const theme = useTheme();
  return [styles.track, { backgroundColor: theme.selected }];
}

const styles = StyleSheet.create({
  track: {
    flexDirection: "row",
    marginHorizontal: Spacing.three,
    marginBottom: Spacing.two,
    padding: Spacing.one,
    borderRadius: BorderRadius.full,
  },
  segment: {
    // Sized to the label, spare width shared out: equal quarters left no room
    // for "Messages" plus its unread badge on narrow phones.
    flexGrow: 1,
    flexBasis: "auto",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: Spacing.one,
    minHeight: 40,
    paddingHorizontal: Spacing.one,
    borderRadius: BorderRadius.full,
  },
  active: Elevation[1],
  pressed: { opacity: 0.7 },
  badge: {
    minWidth: 18,
    height: 18,
    paddingHorizontal: Spacing.one,
    borderRadius: BorderRadius.full,
    alignItems: "center",
    justifyContent: "center",
  },
});
