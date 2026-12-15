/**
 * PromoCodeEditor — bottom sheet to add or edit a promo code. The code and
 * discount type are fixed once created (the backend ignores them on PATCH),
 * so editing only changes the value, limits, ticket types, end date and
 * active state.
 */

import React, { useState } from "react";
import { StyleSheet, View } from "react-native";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import {
  ChoiceChip,
  DateField,
  Field,
  SegmentedControl,
} from "@/shared/components/form-controls";
import { FormInput } from "@/shared/components/form-input";
import { PrimaryButton } from "@/shared/components/primary-button";
import {
  needsOptionSheet,
  OptionSheetField,
} from "@/shared/components/option-sheet";
import { Sheet } from "@/shared/components/sheet";
import { Spacing } from "@/shared/theme/spacing";
import type { DiscountType, PromoCode, PromoCodeInput, TicketType } from "../types/ticket-types";
import {
  draftFromPromo,
  emptyPromoDraft,
  promoDiscountLabel,
  promoRequest,
  type PromoDraft,
  type PromoErrors,
} from "../utils/ticketing-setup";
import { FieldError, ToggleRow } from "./ticket-type-editor";

const DISCOUNT_TYPES: { value: DiscountType; label: string }[] = [
  { value: "PERCENTAGE", label: "Percentage" },
  { value: "FIXED_AMOUNT", label: "Fixed amount" },
];

export function PromoCodeEditor({
  visible,
  currencyCode,
  ticketTypes,
  existing,
  onClose,
  onSave,
}: {
  visible: boolean;
  currencyCode: string;
  ticketTypes: TicketType[];
  existing?: PromoCode;
  onClose: () => void;
  onSave: (body: PromoCodeInput) => Promise<string | null>;
}) {
  const theme = useTheme();
  const [draft, setDraft] = useState<PromoDraft>(() =>
    existing ? draftFromPromo(existing) : emptyPromoDraft(),
  );
  const [errors, setErrors] = useState<PromoErrors>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const set = (patch: Partial<PromoDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const percentage = draft.discountType === "PERCENTAGE";

  const toggleType = (id: string) =>
    set({
      ticketTypeIds: draft.ticketTypeIds.includes(id)
        ? draft.ticketTypeIds.filter((x) => x !== id)
        : [...draft.ticketTypeIds, id],
    });

  const save = async () => {
    const req = promoRequest(draft, existing, currencyCode);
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
      title={existing ? `Edit ${existing.code}` : "Add promo code"}
      onClose={onClose}
      footer={
        <View style={styles.footer}>
          {error ? (
            <ThemedText style={[styles.error, { color: theme.error }]} accessibilityRole="alert">
              {error}
            </ThemedText>
          ) : null}
          <PrimaryButton
            label={existing ? "Save changes" : "Add promo code"}
            onPress={() => void save()}
            loading={saving}
          />
        </View>
      }
    >
      {existing ? (
        <Field label="Code" hint="The code and discount type can't change after it's created.">
          <ThemedText style={styles.fixedCode}>
            {existing.code} · {promoDiscountLabel(existing, currencyCode)}
          </ThemedText>
        </Field>
      ) : (
        <>
          <FormInput
            label="Code"
            value={draft.code}
            onChangeText={(code) => set({ code: code.toUpperCase() })}
            placeholder="EARLYBIRD"
            autoCapitalize="characters"
            autoCorrect={false}
            maxLength={50}
            hint="Buyers type this at checkout. Letters, numbers, - and _ only."
            error={errors.code}
          />
          <SegmentedControl
            label="Discount type"
            values={DISCOUNT_TYPES}
            value={draft.discountType}
            onChange={(discountType) => set({ discountType })}
          />
        </>
      )}
      <FormInput
        label={percentage ? "Discount (%)" : `Discount (${currencyCode})`}
        value={draft.value}
        onChangeText={(value) => set({ value })}
        placeholder={percentage ? "10" : "5.00"}
        keyboardType="decimal-pad"
        error={errors.value}
      />
      <FormInput
        label="Total uses (optional)"
        value={draft.maxUses}
        onChangeText={(maxUses) => set({ maxUses })}
        placeholder="No limit"
        keyboardType="number-pad"
        hint={existing ? `Used ${existing.usedCount} times so far.` : "How many times the code can be used in total."}
        error={errors.maxUses}
      />
      <FormInput
        label="Uses per person (optional)"
        value={draft.maxUsesPerUser}
        onChangeText={(maxUsesPerUser) => set({ maxUsesPerUser })}
        placeholder="No limit"
        keyboardType="number-pad"
        hint="Stops one buyer using it again and again."
        error={errors.maxUsesPerUser}
      />
      {ticketTypes.length > 0 ? (
        <Field
          label="Applies to"
          hint={draft.ticketTypeIds.length ? undefined : "Every ticket type."}
        >
          {needsOptionSheet(ticketTypes.length) ? (
            <OptionSheetField
              title="Applies to"
              options={ticketTypes.map((t) => ({ id: t.id, label: t.name }))}
              multi
              values={draft.ticketTypeIds}
              onChange={(ticketTypeIds) => set({ ticketTypeIds })}
              placeholder="Every ticket type"
            />
          ) : (
            <View style={styles.chips}>
              {ticketTypes.map((t) => (
                <ChoiceChip
                  key={t.id}
                  label={t.name}
                  selected={draft.ticketTypeIds.includes(t.id)}
                  onPress={() => toggleType(t.id)}
                />
              ))}
            </View>
          )}
        </Field>
      ) : null}
      <DateField
        label="Valid until (optional)"
        value={draft.validUntilDate}
        onChange={(validUntilDate) => set({ validUntilDate })}
        optional
      />
      <FieldError text={errors.validUntil} />
      {existing ? (
        <ToggleRow
          label="Active"
          hint="Turn off to stop the code working without deleting it."
          value={draft.active}
          onChange={(active) => set({ active })}
        />
      ) : null}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  footer: { gap: Spacing.two },
  error: { fontSize: 13, lineHeight: 18 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.two },
  fixedCode: { fontSize: 16, fontWeight: "700", letterSpacing: 0.5 },
});
