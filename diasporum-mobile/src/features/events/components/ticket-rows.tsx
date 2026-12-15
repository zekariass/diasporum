/**
 * TicketRows — inline ticket types with quantity steppers (Figma "Ticket Type
 * Row"). An order holds one ticket type, so picking a second type moves the
 * selection to it.
 */
import React from "react";
import { Pressable, StyleSheet, useWindowDimensions, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import type { TicketType } from "../types/ticket-types";
import { availability, formatPrice, maxSelectable } from "../utils/ticket-order-state";

export interface TicketSelection {
  typeId: string;
  quantity: number;
}

/** The selection as far as current stock allows it; null when nothing is left of it. */
export function effectiveSelection(
  types: TicketType[],
  selection: TicketSelection | null,
): { type: TicketType; quantity: number } | null {
  const type = types.find((t) => t.id === selection?.typeId);
  if (!type || !selection || availability(type).kind !== "available") return null;
  const quantity = Math.min(selection.quantity, maxSelectable(type));
  return quantity > 0 ? { type, quantity } : null;
}

interface Props {
  types: TicketType[];
  selection: TicketSelection | null;
  onChange: (selection: TicketSelection | null) => void;
  disabled?: boolean;
}

export function TicketRows({ types, selection, onChange, disabled }: Props) {
  const theme = useTheme();
  // At large text sizes the stepper drops under the ticket name so neither is squeezed.
  const stacked = useWindowDimensions().fontScale > 1.3;
  const chosen = effectiveSelection(types, selection);
  return (
    <View style={s.list}>
      {types.map((t) => {
        const a = availability(t);
        const open = a.kind === "available";
        const quantity = chosen?.type.id === t.id ? chosen.quantity : 0;
        const scarce = a.kind === "available" && a.remaining <= 10 ? a.label : null;
        const limit =
          a.kind === "available" && t.maxPerOrder > 0 && t.maxPerOrder < t.quantityAvailable
            ? `Up to ${t.maxPerOrder} per order`
            : null;
        const detail = [t.description, scarce, limit].filter(Boolean).join(" · ");
        const set = (next: number) =>
          onChange(next > 0 ? { typeId: t.id, quantity: next } : null);
        return (
          <View
            key={t.id}
            style={[
              s.row,
              stacked && s.rowStacked,
              quantity > 0
                ? { borderColor: theme.brand, borderWidth: 1.5 }
                : { borderColor: theme.borderDefault },
              !open && s.closed,
            ]}
          >
            <View style={[s.text, stacked && s.textStacked]}>
              <ThemedText style={TextStyles.name}>{t.name}</ThemedText>
              {detail ? (
                <ThemedText style={TextStyles.caption} themeColor="textSecondary">
                  {detail}
                </ThemedText>
              ) : null}
              <ThemedText style={TextStyles.labelSmall}>
                {formatPrice(t.priceAmount, t.currencyCode)}
              </ThemedText>
            </View>
            {open ? (
              <View style={[s.stepper, stacked && s.stepperStacked]}>
                <StepButton
                  icon="remove"
                  label={`Fewer ${t.name} tickets`}
                  disabled={disabled || quantity === 0}
                  onPress={() => set(quantity - 1)}
                />
                <ThemedText style={[TextStyles.name, s.quantity]} accessibilityLabel={`${quantity} ${t.name} tickets`}>
                  {quantity}
                </ThemedText>
                <StepButton
                  icon="add"
                  label={`More ${t.name} tickets`}
                  disabled={disabled || quantity >= maxSelectable(t)}
                  onPress={() => set(quantity + 1)}
                />
              </View>
            ) : (
              <View style={[s.pill, stacked && s.pillStacked, { backgroundColor: theme.backgroundSelected }]}>
                <ThemedText style={TextStyles.tabLabel} themeColor="textSecondary">
                  {a.label}
                </ThemedText>
              </View>
            )}
          </View>
        );
      })}
    </View>
  );
}

function StepButton({
  icon,
  label,
  disabled,
  onPress,
}: {
  icon: "add" | "remove";
  label: string;
  disabled?: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      hitSlop={4}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      style={[s.step, { borderColor: theme.borderDefault }, disabled && s.stepDisabled]}
    >
      <Ionicons name={icon} size={18} color={theme.text} />
    </Pressable>
  );
}

const s = StyleSheet.create({
  list: { gap: Spacing.two },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderWidth: 1,
    borderRadius: BorderRadius.md,
    paddingHorizontal: Spacing.three,
    paddingVertical: 12,
    minHeight: 64,
  },
  closed: { opacity: 0.6 },
  text: { flex: 1, gap: 2 },
  stepper: { flexDirection: "row", alignItems: "center", gap: Spacing.two },
  step: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  stepDisabled: { opacity: 0.35 },
  quantity: { minWidth: 24, textAlign: "center" },
  pill: { borderRadius: BorderRadius.full, paddingHorizontal: 10, paddingVertical: 4, flexShrink: 1 },
  rowStacked: { flexDirection: "column", alignItems: "stretch" },
  textStacked: { flex: 0 },
  stepperStacked: { alignSelf: "flex-start" },
  pillStacked: { alignSelf: "flex-start" },
});
