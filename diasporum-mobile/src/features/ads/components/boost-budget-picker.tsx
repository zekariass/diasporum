/** Preset boost budgets with the views each buys, and a box for any other amount. */

import React from "react";
import { Pressable, StyleSheet, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { Fonts } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import type { BudgetPreset } from "../utils/boost-plan";

interface Props {
  currency: string;
  options: BudgetPreset[];
  selected: number | "custom";
  onSelect: (choice: number | "custom") => void;
  customValue: string;
  onCustomChange: (value: string) => void;
  error?: string;
}

export function BoostBudgetPicker({
  currency,
  options,
  selected,
  onSelect,
  customValue,
  onCustomChange,
  error,
}: Props) {
  const theme = useTheme();
  const isCustom = selected === "custom";

  return (
    <View style={styles.root}>
      <ThemedText style={TextStyles.overline} themeColor="textSecondary">
        BUDGET
      </ThemedText>

      <View style={styles.grid}>
        {options.map((option) => {
          const active = !isCustom && selected === option.minor;
          return (
            <Pressable
              key={option.minor}
              onPress={() => onSelect(option.minor)}
              accessibilityRole="radio"
              accessibilityState={{ selected: active, checked: active }}
              accessibilityLabel={`${option.label}, ${option.reach}`}
              style={({ pressed }) => [
                styles.option,
                {
                  borderColor: active ? theme.brand : theme.borderDefault,
                  backgroundColor: active ? theme.brandSubtle : theme.background,
                },
                active && { borderWidth: 2 },
                pressed && styles.pressed,
              ]}
            >
              <ThemedText
                style={[
                  styles.amount,
                  active && { color: theme.brand },
                ]}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.7}
              >
                {option.label.replace(/[.,]00$/, "")}
              </ThemedText>
              <ThemedText
                style={[TextStyles.caption, styles.reach, { color: active ? theme.brand : theme.textSecondary }]}
                numberOfLines={2}
              >
                {option.reach}
              </ThemedText>
            </Pressable>
          );
        })}
      </View>

      {/* Custom amount toggle */}
      <Pressable
        onPress={() => onSelect("custom")}
        accessibilityRole="button"
        accessibilityLabel="Enter a custom amount"
        style={({ pressed }) => [
          styles.customToggle,
          {
            borderColor: isCustom ? theme.brand : theme.borderDefault,
            backgroundColor: isCustom ? theme.brandSubtle : theme.background,
          },
          isCustom && { borderWidth: 2 },
          pressed && styles.pressed,
        ]}
      >
        {isCustom ? (
          <View style={styles.customInputRow}>
            <ThemedText style={[styles.currencyLabel, { color: theme.brand }]}>
              {currency}
            </ThemedText>
            <TextInput
              style={[styles.customInput, { color: theme.text }]}
              value={customValue}
              onChangeText={onCustomChange}
              keyboardType="decimal-pad"
              placeholder="0.00"
              placeholderTextColor={theme.textMuted}
              autoFocus
              accessibilityLabel="Custom budget amount"
            />
          </View>
        ) : (
          <View style={styles.customLabelRow}>
            <Ionicons name="create-outline" size={16} color={theme.textSecondary} />
            <ThemedText style={TextStyles.body} themeColor="textSecondary">
              Custom amount
            </ThemedText>
          </View>
        )}
      </Pressable>

      {error ? (
        <ThemedText
          style={[TextStyles.caption, { color: theme.danger }]}
          accessibilityRole="alert"
        >
          {error}
        </ThemedText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: Spacing.two + 4 },
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: Spacing.two,
  },
  option: {
    flex: 1,
    minWidth: 100,
    paddingVertical: Spacing.three,
    paddingHorizontal: Spacing.two,
    borderRadius: BorderRadius.lg,
    borderWidth: 1.5,
    alignItems: "center",
    gap: 6,
  },
  amount: {
    fontFamily: Fonts.bold,
    fontSize: 20,
    lineHeight: 26,
  },
  reach: { textAlign: "center" },
  customToggle: {
    paddingVertical: Spacing.three - 2,
    paddingHorizontal: Spacing.three,
    borderRadius: BorderRadius.lg,
    borderWidth: 1.5,
  },
  customInputRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  currencyLabel: {
    fontFamily: Fonts.semiBold,
    fontSize: 16,
  },
  customInput: {
    flex: 1,
    fontFamily: Fonts.semiBold,
    fontSize: 20,
    paddingVertical: 0,
  },
  customLabelRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    justifyContent: "center",
  },
  pressed: { opacity: 0.8, transform: [{ scale: 0.98 }] },
});
