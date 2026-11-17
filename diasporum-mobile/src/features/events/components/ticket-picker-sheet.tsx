/**
 * TicketPickerSheet — "Get tickets": choose a ticket type (availability and
 * sales window shown, unavailable types disabled), a quantity within
 * min(maxPerOrder, quantityAvailable), and an optional promo code, then
 * reserve. The promo code is NOT sent with the reservation (the backend
 * applies promos when the order is created) — it travels to checkout.
 */

import React, { useState } from "react";
import { Pressable, StyleSheet, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { Sheet } from "@/shared/components/sheet";
import { PrimaryButton } from "@/shared/components/primary-button";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import type { Reservation, TicketType } from "../types/ticket-types";
import type { TicketApi } from "../services/ticket-api";
import { friendlyTicketMessage, ticketErrorCode } from "../utils/ticket-errors";
import { availability, formatPrice, maxSelectable } from "../utils/ticket-order-state";

interface Props {
  visible: boolean;
  eventId: string;
  types: TicketType[];
  ticketApi: TicketApi;
  onClose: () => void;
  onReserved: (reservation: Reservation, promoCode: string | null) => void;
  /** Re-fetch types (e.g. after TICKETS_SOLD_OUT) so availability is current. */
  onRefreshTypes: () => void;
}

export function TicketPickerSheet({
  visible,
  eventId,
  types,
  ticketApi,
  onClose,
  onReserved,
  onRefreshTypes,
}: Props) {
  const theme = useTheme();
  const firstAvailable = types.find((t) => availability(t).kind === "available");
  const [typeId, setTypeId] = useState<string | null>(firstAvailable?.id ?? null);
  const [quantity, setQuantity] = useState(1);
  const [promo, setPromo] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selected = types.find((t) => t.id === typeId) ?? null;
  const max = selected ? maxSelectable(selected) : 0;
  const qty = Math.min(Math.max(quantity, 1), Math.max(max, 1));

  const choose = (t: TicketType) => {
    setTypeId(t.id);
    setQuantity(1);
    setError(null);
  };

  const reserve = async () => {
    if (!selected || busy) return;
    setBusy(true);
    setError(null);
    try {
      const reservation = await ticketApi.reserve(eventId, {
        ticketTypeId: selected.id,
        quantity: qty,
      });
      const code = promo.trim().toUpperCase();
      onReserved(reservation, code.length ? code : null);
    } catch (e) {
      setError(friendlyTicketMessage(e, "Couldn't hold those tickets. Please try again."));
      const code = ticketErrorCode(e);
      if (code === "TICKETS_SOLD_OUT" || code === "TICKET_SALES_CLOSED") onRefreshTypes();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet
      visible={visible}
      title="Get tickets"
      onClose={onClose}
      footer={
        <View style={s.footer}>
          {error ? (
            <ThemedText accessibilityRole="alert" style={[s.error, { color: theme.error }]}>
              {error}
            </ThemedText>
          ) : null}
          <PrimaryButton
            label={
              selected
                ? `Reserve ${qty} × ${selected.name}`
                : "Choose a ticket type"
            }
            onPress={() => void reserve()}
            loading={busy}
            disabled={!selected || max < 1}
          />
          <ThemedText style={s.hint} themeColor="textMuted">
            Tickets are held for a few minutes while you check out.
          </ThemedText>
        </View>
      }
    >
      <View style={s.list}>
        {types.map((t) => {
          const a = availability(t);
          const disabled = a.kind !== "available";
          const isSelected = t.id === typeId;
          return (
            <Pressable
              key={t.id}
              onPress={() => choose(t)}
              disabled={disabled}
              accessibilityRole="radio"
              accessibilityState={{ selected: isSelected, disabled }}
              accessibilityLabel={`${t.name}, ${formatPrice(t.priceAmount, t.currencyCode)}, ${a.label}`}
              style={[
                s.typeCard,
                {
                  borderColor: isSelected ? theme.primary : theme.border,
                  backgroundColor: isSelected ? theme.primarySurface : theme.background,
                  opacity: disabled ? 0.55 : 1,
                },
              ]}
            >
              <Ionicons
                name={isSelected ? "radio-button-on" : "radio-button-off"}
                size={20}
                color={isSelected ? theme.primary : theme.textSecondary}
              />
              <View style={s.typeBody}>
                <View style={s.typeHead}>
                  <ThemedText style={s.typeName} numberOfLines={2}>
                    {t.name}
                  </ThemedText>
                  <ThemedText style={s.typePrice}>
                    {formatPrice(t.priceAmount, t.currencyCode)}
                  </ThemedText>
                </View>
                {t.description ? (
                  <ThemedText style={s.typeDesc} themeColor="textSecondary" numberOfLines={3}>
                    {t.description}
                  </ThemedText>
                ) : null}
                <ThemedText
                  style={[s.typeAvail, { color: disabled ? theme.error : theme.textSecondary }]}
                >
                  {a.label}
                  {a.kind === "available" ? ` · max ${t.maxPerOrder} per order` : ""}
                </ThemedText>
              </View>
            </Pressable>
          );
        })}
      </View>

      {selected && max >= 1 && (
        <View style={s.qtyRow}>
          <ThemedText style={s.label}>Quantity</ThemedText>
          <View style={[s.stepper, { borderColor: theme.border }]}>
            <Pressable
              onPress={() => setQuantity(qty - 1)}
              disabled={qty <= 1}
              accessibilityRole="button"
              accessibilityLabel="Fewer tickets"
              style={[s.stepBtn, qty <= 1 && s.stepDisabled]}
            >
              <Ionicons name="remove" size={20} color={theme.text} />
            </Pressable>
            <ThemedText style={s.qty} accessibilityLabel={`${qty} tickets`}>
              {qty}
            </ThemedText>
            <Pressable
              onPress={() => setQuantity(qty + 1)}
              disabled={qty >= max}
              accessibilityRole="button"
              accessibilityLabel="More tickets"
              style={[s.stepBtn, qty >= max && s.stepDisabled]}
            >
              <Ionicons name="add" size={20} color={theme.text} />
            </Pressable>
          </View>
        </View>
      )}

      <View style={s.promoBlock}>
        <ThemedText style={s.label}>Promo code (optional)</ThemedText>
        <TextInput
          value={promo}
          onChangeText={setPromo}
          placeholder="e.g. EARLYBIRD"
          placeholderTextColor={theme.textMuted}
          autoCapitalize="characters"
          autoCorrect={false}
          maxLength={50}
          accessibilityLabel="Promo code"
          style={[s.promoInput, { color: theme.text, borderColor: theme.border, backgroundColor: theme.backgroundElement }]}
        />
        <ThemedText style={s.hint} themeColor="textMuted">
          Applied at checkout.
        </ThemedText>
      </View>
    </Sheet>
  );
}

const s = StyleSheet.create({
  list: { gap: Spacing.two },
  typeCard: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: Spacing.two,
    borderWidth: 1.5,
    borderRadius: BorderRadius.lg,
    padding: Spacing.three,
  },
  typeBody: { flex: 1, gap: 4 },
  typeHead: { flexDirection: "row", alignItems: "flex-start", gap: Spacing.two },
  typeName: { flex: 1, fontSize: 16, fontWeight: "800", lineHeight: 21 },
  typePrice: { fontSize: 16, fontWeight: "800", lineHeight: 21 },
  typeDesc: { fontSize: 13, lineHeight: 18 },
  typeAvail: { fontSize: 12, fontWeight: "700", lineHeight: 16 },
  qtyRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: Spacing.four,
  },
  label: { fontSize: 15, fontWeight: "700" },
  stepper: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderRadius: BorderRadius.full,
  },
  stepBtn: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  stepDisabled: { opacity: 0.3 },
  qty: { minWidth: 32, textAlign: "center", fontSize: 17, fontWeight: "800" },
  promoBlock: { marginTop: Spacing.four, gap: 6 },
  promoInput: {
    borderWidth: 1,
    borderRadius: BorderRadius.md,
    paddingHorizontal: Spacing.three,
    paddingVertical: 12,
    fontSize: 16,
    letterSpacing: 1,
  },
  footer: { gap: Spacing.two },
  error: { fontSize: 14, textAlign: "center" },
  hint: { fontSize: 12, textAlign: "center" },
});
