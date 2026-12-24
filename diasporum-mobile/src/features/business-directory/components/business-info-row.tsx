/**
 * InfoRow — one tappable line of the business detail info card (address,
 * hours, phone, email, website): outline icon, text with an optional second
 * line, and a trailing chevron. `InfoDivider` separates rows inside the card.
 */
import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";

type IconName = React.ComponentProps<typeof Ionicons>["name"];

export function InfoRow({
  icon,
  label,
  detail,
  detailColor,
  accessibilityLabel,
  onPress,
  trailing = "chevron-forward",
  brand = false,
  expanded,
}: {
  icon: IconName;
  label: string;
  detail?: string | null;
  /** Colour of the second line, e.g. open/closed. */
  detailColor?: string;
  accessibilityLabel: string;
  onPress: () => void;
  trailing?: IconName;
  /** Brand-coloured label, for links. */
  brand?: boolean;
  /** For rows that expand in place. */
  expanded?: boolean;
}) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={expanded === undefined ? undefined : { expanded }}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: theme.pressed }]}
    >
      <Ionicons name={icon} size={20} color={theme.textSecondary} />
      <View style={styles.copy}>
        <ThemedText
          style={TextStyles.body}
          themeColor={brand ? "textBrand" : "textPrimary"}
          numberOfLines={2}
        >
          {label}
        </ThemedText>
        {detail ? (
          <ThemedText
            style={[TextStyles.caption, detailColor ? { color: detailColor } : null]}
            themeColor={detailColor ? undefined : "textSecondary"}
          >
            {detail}
          </ThemedText>
        ) : null}
      </View>
      <Ionicons name={trailing} size={16} color={brand ? theme.textBrand : theme.textMuted} />
    </Pressable>
  );
}

export function InfoDivider() {
  const theme = useTheme();
  return <View style={[styles.divider, { backgroundColor: theme.borderSubtle }]} />;
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.three,
    minHeight: 52,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two + 2,
  },
  copy: { flex: 1, gap: 1 },
  divider: { height: StyleSheet.hairlineWidth, marginHorizontal: Spacing.three },
});
