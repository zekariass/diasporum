/**
 * BoostBudgetPicker — visual preset budget buttons with a custom-amount
 * fallback. Each option shows the amount and a rough reach estimate.
 * The active selection is highlighted with the brand colour.
 */

import React, { useState } from "react";
import { Pressable, StyleSheet, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { Fonts } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";

export interface BudgetOption {
  amount: number;
  /** e.g. "~1,200 people" */
  reach: string;
}

interface Props {
  currency: string;
  options: BudgetOption[];
  selected: number | null;
  onSelect: (amount: number) => void;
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
  const [showCustom, setShowCustom] = useState(false);

  const isCustom =
    showCustom || (selected !== null && !options.some((o) => o.amount === selected));

  return (
    <View style={styles.root}>
      <ThemedText style={TextStyles.overline} themeColor="textSecondary">
        BUDGET
      </ThemedText>

      <View style={styles.grid}>
        {options.map((option) => {
          const active = !isCustom && selected === option.amount;
          return (
            <Pressable
              key={option.amount}
              onPress={() => {
                setShowCustom(false);
                onSelect(option.amount);
              }}
              accessibilityRole="radio"
              accessibilityState={{ selected: active, checked: active }}
              accessibilityLabel={`${currency} ${option.amount}, reaches ${option.reach}`}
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
              >
                {currency} {option.amount}
              </ThemedText>
              <View style={styles.reachRow}>
                <Ionicons
                  name="people-outline"
                  size={13}
                  color={active ? theme.brand : theme.textMuted}
                />
                <ThemedText
                  style={[
                    TextStyles.caption,
                    { color: active ? theme.brand : theme.textSecondary },
                  ]}
                  numberOfLines={1}
                >
                  {option.reach}
                </ThemedText>
              </View>
            </Pressable>
          );
        })}
      </View>

      {/* Custom amount toggle */}
      <Pressable
        onPress={() => {
          setShowCustom(true);
          onSelect(-1); // signal custom
        }}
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
    paddingHorizontal: Spacing.two + 4,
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
  reachRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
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
