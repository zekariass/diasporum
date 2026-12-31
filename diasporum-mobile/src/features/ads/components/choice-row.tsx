/** One radio option in the boost flow: icon, title, a line of detail. */
import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";

export function ChoiceRow({
  icon,
  title,
  detail,
  note,
  price,
  selected,
  onPress,
}: {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  title: string;
  detail: string;
  /** Small highlighted line under the detail. */
  note?: string | null;
  /** Shown before the radio button. */
  price?: string;
  selected: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ selected, checked: selected }}
      accessibilityLabel={[title, detail, note, price].filter(Boolean).join(". ")}
      style={({ pressed }) => [
        styles.option,
        {
          borderColor: selected ? theme.brand : theme.borderDefault,
          backgroundColor: selected ? theme.brandSubtle : theme.background,
        },
        pressed && styles.pressed,
      ]}
    >
      <Ionicons name={icon} size={22} color={selected ? theme.brand : theme.textSecondary} />
      <View style={styles.text}>
        <ThemedText style={TextStyles.name} numberOfLines={2}>{title}</ThemedText>
        <ThemedText style={TextStyles.caption} themeColor="textSecondary">{detail}</ThemedText>
        {note ? (
          <ThemedText style={[TextStyles.labelSmall, { color: theme.premium }]}>{note}</ThemedText>
        ) : null}
      </View>
      {price ? <ThemedText style={TextStyles.headline}>{price}</ThemedText> : null}
      <View
        style={[
          styles.radio,
          selected ? { borderColor: theme.brand, borderWidth: 6 } : { borderColor: theme.borderStrong },
        ]}
      />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  option: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.three - 4,
    paddingVertical: Spacing.three - 2,
    paddingHorizontal: Spacing.three - 2,
    borderRadius: BorderRadius.lg,
    borderWidth: 1.5,
  },
  text: { flex: 1, gap: 2 },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2 },
  pressed: { opacity: 0.8 },
});
