/**
 * DateRangeSelector — preset and custom inclusive date ranges for the
 * advertiser reporting endpoints.
 */

import React, { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { PrimaryButton } from "@/shared/components/primary-button";
import { Sheet } from "@/shared/components/sheet";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import {
  customDateRange,
  dateInput,
  dateInputInZone,
  dateRangeLabel,
  presetDateRange,
  presetDateRangeInZone,
  validDateRange,
  type AdDateRange,
  type DateRangePreset,
} from "../utils/ad-reporting";
import { DateField } from "./ads-ui";

const PRESETS: { value: Exclude<DateRangePreset, "custom">; label: string }[] = [
  { value: "7d", label: "7 days" },
  { value: "30d", label: "30 days" },
  { value: "90d", label: "90 days" },
];

export function DateRangeSelector({
  value,
  onChange,
  timezone,
}: {
  value: AdDateRange;
  onChange: (range: AdDateRange) => void;
  /** Campaign zone the rows are bucketed in; presets anchor to its "today". */
  timezone?: string;
}) {
  const theme = useTheme();
  const [customOpen, setCustomOpen] = useState(false);
  const [from, setFrom] = useState(value.from);
  const [to, setTo] = useState(value.to);
  const [error, setError] = useState<string | null>(null);

  const openCustom = () => {
    setFrom(value.from);
    setTo(value.to);
    setError(null);
    setCustomOpen(true);
  };

  const applyCustom = () => {
    const next = customDateRange(from, to);
    if (!validDateRange(next)) {
      setError("Choose a valid range of at most 366 days.");
      return;
    }
    setCustomOpen(false);
    onChange(next);
  };

  return (
    <View style={styles.root}>
      <View style={styles.chips} accessibilityLabel="Report date range">
        {PRESETS.map((preset) => {
          const selected = value.preset === preset.value;
          return (
            <Pressable
              key={preset.value}
              onPress={() => onChange(timezone ? presetDateRangeInZone(preset.value, timezone) : presetDateRange(preset.value))}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              accessibilityLabel={`Last ${preset.label}`}
              style={[
                styles.chip,
                {
                  borderColor: selected ? theme.inverseBackground : theme.borderDefault,
                  backgroundColor: selected ? theme.inverseBackground : theme.surface,
                },
              ]}
            >
              <ThemedText
                style={[styles.chipText, { color: selected ? theme.inverseText : theme.textSecondary }]}
              >
                {preset.label}
              </ThemedText>
            </Pressable>
          );
        })}
        <Pressable
          onPress={openCustom}
          accessibilityRole="button"
          accessibilityState={{ selected: value.preset === "custom" }}
          accessibilityLabel={value.preset === "custom" ? `Custom range ${dateRangeLabel(value)}` : "Custom range"}
          style={[
            styles.chip,
            {
              borderColor: value.preset === "custom" ? theme.inverseBackground : theme.borderDefault,
              backgroundColor: value.preset === "custom" ? theme.inverseBackground : theme.surface,
            },
          ]}
        >
          <Ionicons
            name="calendar-outline"
            size={14}
            color={value.preset === "custom" ? theme.inverseText : theme.textSecondary}
          />
          <ThemedText
            style={[
              styles.chipText,
              { color: value.preset === "custom" ? theme.inverseText : theme.textSecondary },
            ]}
            numberOfLines={1}
          >
            {value.preset === "custom" ? dateRangeLabel(value) : "Custom"}
          </ThemedText>
        </Pressable>
      </View>

      <Sheet visible={customOpen} title="Custom date range" onClose={() => setCustomOpen(false)}>
        <View style={styles.customBody}>
          <DateField label="Start date" value={from} onChange={setFrom} />
          <DateField label="End date" value={to} onChange={setTo} maximumDate={new Date()} />
          {error ? (
            <ThemedText style={[styles.error, { color: theme.error }]} accessibilityRole="alert">
              {error}
            </ThemedText>
          ) : null}
          <ThemedText style={styles.hint} themeColor="textSecondary">
            Metrics are grouped by the campaign&apos;s timezone.{timezone ? ` There, today is ${dateInputInZone(timezone)}.` : ` Today is ${dateInput(new Date())}.`}
          </ThemedText>
          <PrimaryButton label="Apply range" onPress={applyCustom} />
        </View>
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: Spacing.two },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.two },
  chip: {
    minHeight: 34,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    borderWidth: 1,
    borderRadius: BorderRadius.full,
    paddingHorizontal: Spacing.three - 2,
  },
  chipText: { fontSize: 13, lineHeight: 18, fontWeight: "700" },
  customBody: { gap: Spacing.three },
  error: { fontSize: 13, lineHeight: 18 },
  hint: { fontSize: 12, lineHeight: 16 },
});
