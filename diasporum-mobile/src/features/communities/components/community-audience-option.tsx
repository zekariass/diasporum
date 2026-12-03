/**
 * One audience-targeting option row — radio + icon + label + description,
 * with a disabled state that surfaces the unavailability reason (e.g. an
 * entitlement gate) instead of hiding the constraint.
 */

import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { BrandColors } from "@/shared/theme/colors";
import { BorderRadius } from "@/shared/theme/spacing";

export function CommunityAudienceOption({
  icon,
  label,
  description,
  selected,
  onPress,
  disabled = false,
  disabledReason,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  description?: string;
  selected: boolean;
  onPress: () => void;
  disabled?: boolean;
  disabledReason?: string;
}) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="radio"
      accessibilityLabel={label}
      accessibilityState={{ selected, disabled }}
      style={({ pressed }) => [
        styles.row,
        {
          backgroundColor: selected
            ? theme.primarySurface
            : theme.background,
          borderColor: selected ? theme.primary : theme.border,
        },
        pressed && !disabled && styles.pressed,
        disabled && styles.disabled,
      ]}
    >
      <View
        style={[
          styles.icon,
          {
            backgroundColor: selected
              ? BrandColors.primary
              : theme.backgroundElement,
          },
        ]}
      >
        <Ionicons
          name={icon}
          size={19}
          color={selected ? BrandColors.white : theme.textSecondary}
        />
      </View>
      <View style={styles.texts}>
        <ThemedText
          style={[styles.label, selected && { color: theme.primary }]}
        >
          {label}
        </ThemedText>
        {description ? (
          <ThemedText style={styles.description} themeColor="textSecondary">
            {description}
          </ThemedText>
        ) : null}
        {disabled && disabledReason ? (
          <View style={styles.reasonRow}>
            <Ionicons
              name="lock-closed-outline"
              size={12}
              color={theme.warning}
            />
            <ThemedText style={[styles.reason, { color: theme.warning }]}>
              {disabledReason}
            </ThemedText>
          </View>
        ) : null}
      </View>
      <View
        style={[
          styles.radio,
          {
            borderColor: selected ? theme.primary : theme.border,
            backgroundColor: selected ? BrandColors.primary : "transparent",
          },
        ]}
      >
        {selected ? (
          <Ionicons name="checkmark" size={13} color={BrandColors.white} />
        ) : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: 64,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 10,
    borderWidth: 1,
    borderRadius: 14,
  },
  pressed: { opacity: 0.72 },
  disabled: { opacity: 0.55 },
  icon: {
    width: 38,
    height: 38,
    borderRadius: BorderRadius.md,
    alignItems: "center",
    justifyContent: "center",
  },
  texts: { flex: 1, gap: 1 },
  label: { fontSize: 14, lineHeight: 20, fontWeight: "700" },
  description: { fontSize: 11, lineHeight: 16 },
  reasonRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginTop: 2,
  },
  reason: { flex: 1, fontSize: 11, lineHeight: 15, fontWeight: "600" },
  radio: {
    width: 22,
    height: 22,
    borderRadius: BorderRadius.full,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
});
