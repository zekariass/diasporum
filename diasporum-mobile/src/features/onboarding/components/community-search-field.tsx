import React from "react";
import { StyleSheet, TextInput } from "react-native";

import { useTheme } from "@/hooks/use-theme";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";

export function CommunitySearchField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const theme = useTheme();
  return (
    <TextInput
      value={value}
      onChangeText={onChange}
      placeholder="Search communities"
      placeholderTextColor={theme.textSecondary}
      accessibilityLabel="Search communities"
      style={[styles.search, { borderColor: theme.border, color: theme.text }]}
    />
  );
}

const styles = StyleSheet.create({
  search: { borderWidth: 1, borderRadius: BorderRadius.full, paddingHorizontal: Spacing.three, minHeight: 44, fontSize: 15 },
});
