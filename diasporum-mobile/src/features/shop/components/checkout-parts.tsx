/**
 * Pieces shared by the cart and checkout (concept "Checkout"): the item
 * thumbnail with a stand-in for listings without photos, the pill quantity
 * stepper, single-choice rows, summary rows and the secure-payment note under
 * the pay button.
 */
import React from "react";
import { Image } from "expo-image";
import { Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";

export function LineThumb({ uri, size = 56 }: { uri: string | null; size?: number }) {
  const theme = useTheme();
  return (
    <View style={[styles.thumb, { width: size, height: size, backgroundColor: theme.categoryShopSubtle }]}>
      {uri ? (
        <Image transition={150} source={{ uri }} style={StyleSheet.absoluteFill} contentFit="cover" />
      ) : (
        <Ionicons name="bag-handle-outline" size={Math.round(size * 0.4)} color={theme.categoryShop} />
      )}
    </View>
  );
}

/** − n + in a rounded track; at one unit the minus becomes a remove (bin) button. */
export function QuantityStepper({
  quantity,
  itemName,
  onChange,
  disabled = false,
}: {
  quantity: number;
  itemName: string;
  onChange: (quantity: number) => void;
  /** Locks both buttons, e.g. while the previous change is being saved. */
  disabled?: boolean;
}) {
  const theme = useTheme();
  const removes = quantity <= 1;
  return (
    <View style={[styles.stepper, { backgroundColor: theme.surface, borderColor: theme.borderSubtle }]}>
      <StepButton
        icon={removes ? "trash-outline" : "remove"}
        label={removes ? `Remove ${itemName}` : `Decrease quantity of ${itemName}`}
        disabled={disabled}
        onPress={() => onChange(quantity - 1)}
      />
      <ThemedText style={[TextStyles.labelSmall, styles.quantity]}>{quantity}</ThemedText>
      <StepButton
        icon="add"
        label={`Increase quantity of ${itemName}`}
        disabled={disabled}
        onPress={() => onChange(quantity + 1)}
      />
    </View>
  );
}

function StepButton({
  icon,
  label,
  onPress,
  disabled,
}: {
  icon: "add" | "remove" | "trash-outline";
  label: string;
  onPress: () => void;
  disabled: boolean;
}) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      style={({ pressed }) => [
        styles.step,
        { backgroundColor: theme.surfaceRaised },
        pressed && styles.pressed,
        disabled && styles.disabled,
      ]}
    >
      <Ionicons name={icon} size={icon === "trash-outline" ? 15 : 17} color={theme.textPrimary} />
    </Pressable>
  );
}

/** One option of a single choice (address, shipping, payment method), with a radio mark. */
export function ChoiceRow({
  label,
  detail,
  trailing,
  selected,
  onPress,
}: {
  label: string;
  detail?: string;
  /** Right-aligned value, e.g. the shipping price. */
  trailing?: string;
  selected: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      style={({ pressed }) => [
        styles.choice,
        { borderColor: selected ? theme.brand : theme.borderDefault, backgroundColor: selected ? theme.brandSubtle : theme.canvas },
        pressed && styles.pressed,
      ]}
    >
      <Ionicons
        name={selected ? "radio-button-on" : "radio-button-off"}
        size={20}
        color={selected ? theme.brand : theme.textMuted}
      />
      <View style={styles.choiceText}>
        <ThemedText style={TextStyles.body}>{label}</ThemedText>
        {detail ? (
          <ThemedText style={TextStyles.caption} themeColor="textSecondary">{detail}</ThemedText>
        ) : null}
      </View>
      {trailing ? <ThemedText style={TextStyles.labelSmall}>{trailing}</ThemedText> : null}
    </Pressable>
  );
}

export function SummaryRow({ label, value, total = false }: { label: string; value: string; total?: boolean }) {
  return (
    <View style={styles.summaryRow}>
      <ThemedText style={total ? TextStyles.headline : TextStyles.secondary} themeColor={total ? "textPrimary" : "textSecondary"}>
        {label}
      </ThemedText>
      <ThemedText style={total ? TextStyles.headline : TextStyles.secondary}>{value}</ThemedText>
    </View>
  );
}

export function SecureNote({ children }: { children: string }) {
  const theme = useTheme();
  return (
    <View style={styles.secure}>
      <Ionicons name="lock-closed-outline" size={13} color={theme.textSecondary} />
      <ThemedText style={[TextStyles.caption, styles.secureText]} themeColor="textSecondary">
        {children}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  thumb: { borderRadius: BorderRadius.md, overflow: "hidden", alignItems: "center", justifyContent: "center" },
  stepper: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.one,
    padding: 3,
    borderRadius: BorderRadius.full,
    borderWidth: StyleSheet.hairlineWidth,
  },
  step: { width: 30, height: 30, borderRadius: BorderRadius.full, alignItems: "center", justifyContent: "center" },
  pressed: { opacity: 0.7 },
  disabled: { opacity: 0.45 },
  quantity: { minWidth: 20, textAlign: "center" },
  choice: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 12,
    borderRadius: BorderRadius.md,
    borderWidth: 1,
  },
  choiceText: { flex: 1, gap: 2 },
  summaryRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 12 },
  secure: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: Spacing.one },
  secureText: { flexShrink: 1, textAlign: "center" },
});
