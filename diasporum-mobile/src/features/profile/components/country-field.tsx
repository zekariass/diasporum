/**
 * Edit-profile country field: label, then flag, name and chevron in the same
 * shell as the form inputs around it. Opens the onboarding country picker.
 */
import React, { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import type { CountryView } from "@/features/communities/types/community-types";
import { CountryPickerSheet } from "@/features/onboarding/components/country-picker-sheet";
import { useTheme } from "@/hooks/use-theme";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";

export function CountryField({
  label,
  sheetSubtitle,
  icon,
  countries,
  value,
  onChange,
  loading,
  loadError,
  onRetry,
  hint,
}: {
  label: string;
  sheetSubtitle: string;
  icon: keyof typeof Ionicons.glyphMap;
  countries: readonly CountryView[];
  value: string | null;
  onChange: (countryId: string) => void;
  loading: boolean;
  loadError: string | null;
  onRetry: () => void;
  hint?: string;
}) {
  const theme = useTheme();
  const [open, setOpen] = useState(false);
  const selected = countries.find((c) => c.id === value);
  return (
    <View style={styles.container}>
      <ThemedText style={TextStyles.labelSmall}>{label}</ThemedText>
      <Pressable
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${selected?.name ?? "not selected"}`}
        accessibilityHint="Opens the country list"
        style={({ pressed }) => [
          styles.field,
          { backgroundColor: theme.surface, borderColor: theme.borderDefault },
          pressed && styles.pressed,
        ]}
      >
        {selected?.flagEmoji ? <ThemedText style={styles.flag}>{selected.flagEmoji}</ThemedText> : null}
        <ThemedText
          style={[TextStyles.body, styles.value]}
          themeColor={selected ? "textPrimary" : "textMuted"}
          numberOfLines={1}
        >
          {selected?.name ?? (loading ? "Loading countries…" : "Choose a country")}
        </ThemedText>
        <Ionicons name="chevron-down" size={18} color={theme.textSecondary} />
      </Pressable>
      {hint ? (
        <ThemedText style={TextStyles.caption} themeColor="textSecondary">
          {hint}
        </ThemedText>
      ) : null}
      <CountryPickerSheet
        visible={open}
        title={label}
        subtitle={sheetSubtitle}
        icon={icon}
        countries={countries}
        selectedId={value}
        onSelect={(country) => onChange(country.id)}
        onClose={() => setOpen(false)}
        loading={loading}
        error={loadError}
        onRetry={onRetry}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: Spacing.one },
  field: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    minHeight: 48,
    borderWidth: 1,
    borderRadius: BorderRadius.md,
    paddingHorizontal: Spacing.three,
  },
  flag: { fontSize: 18, lineHeight: 24 },
  value: { flex: 1 },
  pressed: { opacity: 0.7 },
});
