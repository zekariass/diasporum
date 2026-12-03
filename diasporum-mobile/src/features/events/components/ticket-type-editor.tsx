/**
 * TicketTypeEditor — bottom sheet to add or edit one ticket type: name,
 * description, free / price, quantity, per-order limit, optional sales end
 * date and (when editing) on-sale / paused. Validation via
 * ticketTypeRequest; the server's answer (or error) is handled by the caller.
 */

import React, { useState } from "react";
import { StyleSheet, Switch, View } from "react-native";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { DateField, Field, FormInput } from "@/shared/components/form-controls";
import { PrimaryButton } from "@/shared/components/primary-button";
import { Sheet } from "@/shared/components/sheet";
import { BrandColors } from "@/shared/theme/colors";
import { Spacing } from "@/shared/theme/spacing";
import type { TicketType, TicketTypeInput } from "../types/ticket-types";
import {
  draftFromTicketType,
  emptyTicketTypeDraft,
  ticketTypeRequest,
  type TicketTypeDraft,
} from "../utils/ticketing-setup";

export function TicketTypeEditor({
  visible,
  currencyCode,
  existing,
  onClose,
  onSave,
}: {
  visible: boolean;
  currencyCode: string;
  /** Edit this type; undefined = create. */
  existing?: TicketType;
  onClose: () => void;
  /** Resolves to an error message to show, or null on success. */
  onSave: (body: TicketTypeInput) => Promise<string | null>;
}) {
  const theme = useTheme();
  const [draft, setDraft] = useState<TicketTypeDraft>(() =>
    existing ? draftFromTicketType(existing) : emptyTicketTypeDraft(),
  );
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const set = (patch: Partial<TicketTypeDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const held = existing ? existing.quantitySold + existing.quantityReserved : 0;

  const save = async () => {
    const req = ticketTypeRequest(draft, existing);
    if (!req.ok) {
      setError(req.error);
      return;
    }
    setSaving(true);
    setError(null);
    const failure = await onSave(req.body);
    setSaving(false);
    if (failure) setError(failure);
  };

  return (
    <Sheet
      visible={visible}
      title={existing ? "Edit ticket type" : "Add ticket type"}
      onClose={onClose}
      footer={
        <View style={styles.footer}>
          {error ? (
            <ThemedText style={[styles.error, { color: theme.error }]} accessibilityRole="alert">
              {error}
            </ThemedText>
          ) : null}
          <PrimaryButton
            label={existing ? "Save changes" : "Add ticket type"}
            onPress={() => void save()}
            loading={saving}
          />
        </View>
      }
    >
      <FormInput
        label="Name"
        value={draft.name}
        onChangeText={(name) => set({ name })}
        placeholder="e.g. General admission, Early bird, VIP"
        maxLength={150}
      />
      <FormInput
        label="Description (optional)"
        value={draft.description}
        onChangeText={(description) => set({ description })}
        placeholder="What's included"
        multiline
        maxLength={1000}
      />
      <ToggleRow
        label="Free ticket"
        hint="Attendees still reserve a ticket, but pay nothing."
        value={draft.free}
        onChange={(free) => set({ free })}
      />
      {!draft.free ? (
        <FormInput
          label={`Price (${currencyCode})`}
          value={draft.price}
          onChangeText={(price) => set({ price })}
          placeholder="0.00"
          keyboardType="decimal-pad"
          hint={existing && existing.quantitySold > 0 ? "A new price only applies to future orders." : undefined}
        />
      ) : null}
      <FormInput
        label="Tickets available"
        value={draft.quantity}
        onChangeText={(quantity) => set({ quantity })}
        placeholder="100"
        keyboardType="number-pad"
        hint={held > 0 ? `${held} already sold or held — the total can't go below that.` : undefined}
      />
      <FormInput
        label="Max per order"
        value={draft.maxPerOrder}
        onChangeText={(maxPerOrder) => set({ maxPerOrder })}
        keyboardType="number-pad"
      />
      <DateField
        label="Sales end (optional)"
        value={draft.salesEndDate}
        onChange={(salesEndDate) => set({ salesEndDate })}
        optional
      />
      <ThemedText type="small" themeColor="textSecondary" style={styles.note}>
        Leave empty to keep selling until the event starts.
      </ThemedText>
      {existing ? (
        <ToggleRow
          label="On sale"
          hint="Pause to hide this ticket type from buyers without deleting it."
          value={draft.active}
          onChange={(active) => set({ active })}
        />
      ) : null}
    </Sheet>
  );
}

export function ToggleRow({
  label,
  hint,
  value,
  onChange,
  disabled,
}: {
  label: string;
  hint?: string;
  value: boolean;
  onChange: (value: boolean) => void;
  disabled?: boolean;
}) {
  const theme = useTheme();
  return (
    <Field label={label} hint={hint}>
      <View style={styles.toggleRow}>
        <ThemedText themeColor="textSecondary" style={styles.toggleState}>
          {value ? "On" : "Off"}
        </ThemedText>
        <Switch
          value={value}
          onValueChange={onChange}
          disabled={disabled}
          accessibilityLabel={label}
          trackColor={{ true: theme.primary, false: theme.border }}
          thumbColor={BrandColors.white}
        />
      </View>
    </Field>
  );
}

const styles = StyleSheet.create({
  footer: { gap: Spacing.two },
  error: { fontSize: 13, lineHeight: 18 },
  note: { marginTop: -Spacing.two, marginBottom: Spacing.two },
  toggleRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  toggleState: { fontSize: 14 },
});
