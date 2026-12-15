/**
 * TicketTypeEditor — bottom sheet to add or edit one ticket type: name,
 * description, free / price (in the event's currency, with that currency's
 * decimals), quantity, per-order limit, sale window (optional start and end
 * dates) and (when editing) on-sale / paused, plus a preview of the fees.
 * Problems are marked on the field they belong to; the server's answer (or
 * error) is handled by the caller.
 */

import React, { useState } from "react";
import { StyleSheet, Switch, View } from "react-native";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { DateField, Field } from "@/shared/components/form-controls";
import { FormInput } from "@/shared/components/form-input";
import { PrimaryButton } from "@/shared/components/primary-button";
import { Sheet } from "@/shared/components/sheet";

import { Spacing } from "@/shared/theme/spacing";
import type { FeePaidBy, TicketType, TicketTypeInput } from "../types/ticket-types";
import {
  draftFromTicketType,
  emptyTicketTypeDraft,
  priceHint,
  ticketTypeRequest,
  type TicketTypeDraft,
  type TicketTypeErrors,
} from "../utils/ticketing-setup";
import { FeePreviewCard } from "./fee-preview";

export function FieldError({ text }: { text?: string | null }) {
  const theme = useTheme();
  if (!text) return null;
  return (
    <ThemedText
      style={[styles.fieldError, { color: theme.danger }]}
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
    >
      {text}
    </ThemedText>
  );
}

export function TicketTypeEditor({
  visible,
  eventId,
  currencyCode,
  feeModel,
  existing,
  onClose,
  onSave,
}: {
  visible: boolean;
  eventId: string;
  currencyCode: string;
  /** The event's effective fee model, for the fee preview. */
  feeModel: FeePaidBy;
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
  const [errors, setErrors] = useState<TicketTypeErrors>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const set = (patch: Partial<TicketTypeDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const held = existing ? existing.quantitySold + existing.quantityReserved : 0;
  const initialPrice = existing ? draftFromTicketType(existing) : null;
  const priceChanged = !!initialPrice && (draft.free !== initialPrice.free || draft.price !== initialPrice.price);

  const save = async () => {
    const req = ticketTypeRequest(draft, existing, currencyCode);
    if (!req.ok) {
      setErrors(req.errors);
      setError(req.error);
      return;
    }
    setErrors({});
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
        autoCapitalize="sentences"
        error={errors.name}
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
          placeholder={priceHint(currencyCode).includes("whole") ? "0" : "0.00"}
          keyboardType="decimal-pad"
          hint={
            existing && existing.quantitySold > 0
              ? "A new price only applies to future orders."
              : "What one ticket costs, before any booking fee."
          }
          error={errors.price}
        />
      ) : null}
      <FormInput
        label="Tickets available"
        value={draft.quantity}
        onChangeText={(quantity) => set({ quantity })}
        placeholder="100"
        keyboardType="number-pad"
        hint={held > 0 ? `${held} already sold or held — the total can't go below that.` : undefined}
        error={errors.quantity}
      />
      <FormInput
        label="Max per order"
        value={draft.maxPerOrder}
        onChangeText={(maxPerOrder) => set({ maxPerOrder })}
        keyboardType="number-pad"
        hint="The most one buyer can take in a single order."
        error={errors.maxPerOrder}
      />
      <DateField
        label="Sales start (optional)"
        value={draft.salesStartDate}
        onChange={(salesStartDate) => set({ salesStartDate })}
        optional
      />
      <ThemedText type="small" themeColor="textSecondary" style={styles.note}>
        Leave empty to put it on sale straight away.
      </ThemedText>
      <FieldError text={errors.salesStart} />
      <DateField
        label="Sales end (optional)"
        value={draft.salesEndDate}
        onChange={(salesEndDate) => set({ salesEndDate })}
        optional
      />
      <ThemedText type="small" themeColor="textSecondary" style={styles.note}>
        {existing
          ? "Sales close at the end of this day. Leaving it empty keeps the current end."
          : "Sales close at the end of this day. Leave empty to keep selling until the event starts."}
      </ThemedText>
      <FieldError text={errors.salesEnd} />
      {existing ? (
        <ToggleRow
          label="On sale"
          hint="Pause to hide this ticket type from buyers without deleting it."
          value={draft.active}
          onChange={(active) => set({ active })}
        />
      ) : null}
      {!draft.free ? (
        <FeePreviewCard
          eventId={eventId}
          ticketTypeId={existing?.active ? existing.id : undefined}
          currencyCode={currencyCode}
          feeModel={feeModel}
          priceChanged={priceChanged}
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
          thumbColor={theme.staticWhite}
        />
      </View>
    </Field>
  );
}

const styles = StyleSheet.create({
  footer: { gap: Spacing.two },
  error: { fontSize: 13, lineHeight: 18 },
  fieldError: { fontSize: 13, lineHeight: 18, marginTop: -Spacing.two },
  note: { marginTop: -Spacing.two },
  toggleRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  toggleState: { fontSize: 14 },
});
