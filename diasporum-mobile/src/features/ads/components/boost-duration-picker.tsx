/**
 * BoostDurationPicker — preset duration cards for the Boost flow.
 * Each option shows the number of days and a "best for" hint.
 */

import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { Fonts } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";

export interface DurationOption {
  days: number;
  label: string;
  hint: string;
}

export const DEFAULT_DURATIONS: DurationOption[] = [
  { days: 3, label: "3 days", hint: "Quick promotion" },
  { days: 7, label: "1 week", hint: "Most popular" },
  { days: 14, label: "2 weeks", hint: "Best reach" },
];

interface Props {
  options?: DurationOption[];
  selected: number;
  onSelect: (days: number) => void;
}

export function BoostDurationPicker({
  options = DEFAULT_DURATIONS,
  selected,
  onSelect,
}: Props) {
  const theme = useTheme();

  return (
    <View style={styles.root}>
      <ThemedText style={TextStyles.overline} themeColor="textSecondary">
        HOW LONG
      </ThemedText>

      <View style={styles.row} accessibilityRole="radiogroup">
        {options.map((option) => {
          const active = selected === option.days;
          const popular = option.days === 7;
          return (
            <Pressable
              key={option.days}
              onPress={() => onSelect(option.days)}
              accessibilityRole="radio"
              accessibilityState={{ selected: active, checked: active }}
              accessibilityLabel={`${option.label}, ${option.hint}`}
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
              {popular && !active ? (
                <View
                  style={[styles.popularBadge, { backgroundColor: theme.brand }]}
                >
                  <Ionicons name="star" size={8} color={theme.textOnBrand} />
                  <ThemedText
                    style={[styles.popularText, { color: theme.textOnBrand }]}
                  >
                    Popular
                  </ThemedText>
                </View>
              ) : null}

              <ThemedText
                style={[styles.days, active && { color: theme.brand }]}
              >
                {option.days}
              </ThemedText>
              <ThemedText
                style={[TextStyles.labelSmall, active && { color: theme.brand }]}
              >
                {option.days === 1 ? "day" : "days"}
              </ThemedText>
              <ThemedText
                style={TextStyles.caption}
                themeColor="textSecondary"
                numberOfLines={1}
              >
                {option.hint}
              </ThemedText>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: Spacing.two + 4 },
  row: {
    flexDirection: "row",
    gap: Spacing.two,
  },
  option: {
    flex: 1,
    paddingVertical: Spacing.three,
    paddingHorizontal: Spacing.two,
    borderRadius: BorderRadius.lg,
    borderWidth: 1.5,
    alignItems: "center",
    gap: 2,
  },
  days: {
    fontFamily: Fonts.bold,
    fontSize: 28,
    lineHeight: 34,
  },
  popularBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: BorderRadius.full,
    marginBottom: 4,
  },
  popularText: {
    fontFamily: Fonts.semiBold,
    fontSize: 10,
    lineHeight: 14,
    letterSpacing: 0.3,
  },
  pressed: { opacity: 0.8, transform: [{ scale: 0.98 }] },
});
