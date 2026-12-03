/**
 * One community row in the picker list: flag/monogram badge, name, secondary
 * line (description or access hint) and a selection indicator. Only renders
 * data the API actually supplies — no invented counts or descriptions.
 */

import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { BrandColors } from "@/shared/theme/colors";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import type { CommunityRef } from "../types/community-targeting.types";
import {
  communityBadgeText,
  communityFlagPair,
  communitySubLabel,
} from "../utils/community-format";

export function CommunityListItem({
  community,
  selected = false,
  onPress,
  disabled = false,
  multi = false,
}: {
  community: CommunityRef;
  selected?: boolean;
  /** Undefined renders a non-interactive display row (e.g. read-only context). */
  onPress?: () => void;
  disabled?: boolean;
  /** Multiple mode shows a checkbox; single mode a radio. */
  multi?: boolean;
}) {
  const theme = useTheme();
  const flags = communityFlagPair(community.slug);
  const subLabel = communitySubLabel(community);
  const interactive = onPress != null && !disabled;

  const body = (
    <>
      <View
        style={[
          styles.badge,
          {
            backgroundColor: selected
              ? BrandColors.primary
              : theme.primarySurface,
          },
        ]}
      >
        {flags ? (
          <ThemedText style={styles.flagText}>{flags}</ThemedText>
        ) : (
          <ThemedText
            style={[
              styles.badgeText,
              { color: selected ? BrandColors.white : theme.primary },
            ]}
          >
            {communityBadgeText(community.slug, community.name)}
          </ThemedText>
        )}
      </View>
      <View style={styles.texts}>
        <ThemedText
          style={[styles.name, selected && { color: theme.primary }]}
          numberOfLines={2}
        >
          {community.name}
        </ThemedText>
        {subLabel ? (
          <ThemedText
            style={styles.sub}
            themeColor="textSecondary"
            numberOfLines={1}
          >
            {subLabel}
          </ThemedText>
        ) : null}
      </View>
      {onPress != null ? (
        <View
          style={[
            multi ? styles.checkBox : styles.radio,
            {
              borderColor: selected ? theme.primary : theme.border,
              backgroundColor: selected
                ? BrandColors.primary
                : "transparent",
            },
          ]}
        >
          {selected ? (
            <Ionicons
              name="checkmark"
              size={13}
              color={BrandColors.white}
            />
          ) : null}
        </View>
      ) : null}
    </>
  );

  const rowStyle = [
    styles.row,
    {
      backgroundColor: selected
        ? theme.primarySurface
        : theme.backgroundElement,
      borderColor: selected ? theme.primary : "transparent",
    },
    disabled && styles.disabled,
  ];

  if (onPress == null) {
    return <View style={rowStyle}>{body}</View>;
  }
  return (
    <Pressable
      onPress={onPress}
      disabled={!interactive}
      accessibilityRole={multi ? "checkbox" : "radio"}
      accessibilityLabel={community.name}
      accessibilityState={{ selected, disabled: !interactive }}
      style={({ pressed }) => [
        ...rowStyle,
        pressed && interactive && styles.pressed,
      ]}
    >
      {body}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: 64,
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.three - 4,
    padding: Spacing.two + 2,
    borderWidth: 1,
    borderRadius: 14,
  },
  pressed: { opacity: 0.72 },
  disabled: { opacity: 0.45 },
  badge: {
    width: 46,
    height: 42,
    borderRadius: BorderRadius.md,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  badgeText: { fontSize: 13, fontWeight: "800" },
  flagText: { fontSize: 11 },
  texts: { flex: 1, gap: 2 },
  name: { fontSize: 14, lineHeight: 19, fontWeight: "700" },
  sub: { fontSize: 11, lineHeight: 15 },
  radio: {
    width: 22,
    height: 22,
    borderRadius: BorderRadius.full,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
  checkBox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
});
