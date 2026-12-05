/** Seller's choice to name the dispatch town on their product pages. Off until turned on. */
import React from "react";
import { StyleSheet, View } from "react-native";

import { ThemedText } from "@/components/themed-text";
import { Toggle } from "@/shared/components/toggle";
import { useTheme } from "@/hooks/use-theme";
import { BorderRadius, Space } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";

export function ShopTownSetting({
  value,
  town,
  disabled,
  onChange,
}: {
  value: boolean;
  /** Town of the dispatch address; null until the shop has one. */
  town: string | null;
  disabled: boolean;
  onChange: (value: boolean) => void;
}) {
  const theme = useTheme();
  const explanation = !town
    ? "Add a dispatch address under Shipping to use this."
    : value
      ? `Buyers see “Dispatches from ${town}”. Your street and postcode are never shown.`
      : `Buyers don’t see where you dispatch from. Turning this on shows ${town}.`;

  return (
    <View style={[styles.row, { borderColor: theme.border }]}>
      <View style={styles.text}>
        <ThemedText style={TextStyles.name}>Show town on product pages</ThemedText>
        <ThemedText style={TextStyles.caption} themeColor="textSecondary">{explanation}</ThemedText>
      </View>
      <Toggle
        value={value}
        onValueChange={onChange}
        disabled={disabled}
        accessibilityLabel="Show town on product pages"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: Space.md,
    padding: Space.md,
    borderWidth: 1,
    borderRadius: BorderRadius.lg,
  },
  text: { flex: 1, minWidth: 0, gap: 2 },
});
