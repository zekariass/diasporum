/**
 * Seller discount codes: create form + list. The form sends exactly what the
 * backend validates (see utils/discount-form.ts) — FIXED_AMOUNT with a
 * currency, no value for FREE_SHIPPING, and an explicit start/end window.
 */
import React, { useState } from "react";
import { View } from "react-native";

import { ThemedText } from "@/components/themed-text";
import { PrimaryButton } from "@/shared/components/primary-button";
import { DatePickerField } from "@/shared/components/date-picker-field";
import { useTheme } from "@/hooks/use-theme";
import type { createShopApi } from "../services/shop-api";
import type { DiscountCode } from "../types/shop-types";
import { amountStepHint, amountStepProblem } from "../utils/money-input";
import { shopActionErrorMessage } from "../utils/payment-labels";
import { NO_PRICE_OR_DISCOUNT_ROLE_NOTE } from "../utils/seller-permissions";
import { Chip, formatMinorIn, StatusPill } from "./shop-ui";
import { FieldCell, FieldRow, FormInput } from "./shop-forms";
import {
  buildDiscountInput,
  DISCOUNT_KINDS,
  discountSummary,
  emptyDiscountDraft,
  type DiscountDraft,
} from "../utils/discount-form";
import { appAlert } from "@/shared/components/alert-host";

export function SellerDiscountsPanel({
  api,
  shopId,
  discounts,
  currency,
  supportedCurrencies,
  onChange,
  canManage = true,
}: {
  api: ReturnType<typeof createShopApi>;
  shopId: string;
  discounts: DiscountCode[];
  /** The shop's market currency; the default for new codes. */
  currency: string;
  supportedCurrencies: string[];
  onChange: (discounts: DiscountCode[]) => void;
  /** False for roles without SHOP_ADMIN: the list stays visible, creating and pausing codes do not. */
  canManage?: boolean;
}) {
  const theme = useTheme();
  const [draft, setDraft] = useState<DiscountDraft>(() => emptyDiscountDraft(currency));
  const [saving, setSaving] = useState(false);
  const patch = (next: Partial<DiscountDraft>) => setDraft((d) => ({ ...d, ...next }));
  const card = { backgroundColor: theme.backgroundElement, borderRadius: 12, padding: 12, gap: 8 };

  const create = async () => {
    const built = buildDiscountInput(draft);
    if ("error" in built) {
      appAlert("Check the discount code", built.error);
      return;
    }
    setSaving(true);
    try {
      await api.createDiscount(shopId, built.input);
      setDraft(emptyDiscountDraft(draft.currency));
      onChange(await api.discounts(shopId));
    } catch (cause) {
      appAlert("Could not create code", shopActionErrorMessage(cause, "Try again."));
    } finally {
      setSaving(false);
    }
  };

  // Fixed amounts are charged as they are, so three-decimal currencies need steps of 0.010.
  const fixedAmountHint = draft.kind === "FIXED_AMOUNT" ? amountStepHint(draft.currency) : null;
  const amountPlaceholder = draft.kind === "PERCENTAGE" ? "Percent off (e.g. 10)" : "Amount off (e.g. 5.00)";

  return (
    <View style={{ gap: 10 }}>
      {!canManage ? (
        <View style={card}>
          <ThemedText type="smallBold" style={{ color: theme.text }}>Discount codes are managed by a shop admin</ThemedText>
          <ThemedText type="small" style={{ color: theme.textSecondary }}>{NO_PRICE_OR_DISCOUNT_ROLE_NOTE}</ThemedText>
        </View>
      ) : (
      <View style={card}>
        <ThemedText type="smallBold" style={{ color: theme.text }}>New discount code</ThemedText>
        <FormInput value={draft.code} onChangeText={(code) => patch({ code })}
          placeholder="Code (e.g. SAVE10)" autoCapitalize="characters" />
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {DISCOUNT_KINDS.map((k) => (
            <Chip key={k.key} label={k.label} selected={draft.kind === k.key}
              onPress={() => patch({ kind: k.key })} />
          ))}
        </View>
        {draft.kind !== "FREE_SHIPPING" ? (
          <FormInput value={draft.value} onChangeText={(value) => patch({ value })}
            placeholder={amountPlaceholder} keyboardType="decimal-pad" />
        ) : (
          <ThemedText type="small" style={{ color: theme.textSecondary }}>
            Makes the buyer’s delivery free from your shop.
          </ThemedText>
        )}
        {fixedAmountHint ? (
          <ThemedText type="small"
            style={{ color: amountStepProblem(draft.value, draft.currency) ? theme.error : theme.textSecondary }}>
            {fixedAmountHint}.
          </ThemedText>
        ) : null}
        {supportedCurrencies.length > 1 ? (
          <View style={{ gap: 4 }}>
            <ThemedText type="small" style={{ color: theme.textSecondary }}>Currency</ThemedText>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              {supportedCurrencies.map((code) => (
                <Chip key={code} label={code} selected={draft.currency === code}
                  onPress={() => patch({ currency: code })} />
              ))}
            </View>
          </View>
        ) : (
          <FormInput label="Currency" value={draft.currency}
            onChangeText={(text) => patch({ currency: text.toUpperCase().slice(0, 3) })}
            placeholder="e.g. GBP" autoCapitalize="characters" />
        )}
        <FieldRow>
          <FieldCell>
            <FormInput value={draft.minOrder} onChangeText={(minOrder) => patch({ minOrder })}
              placeholder="Min order (optional)" keyboardType="decimal-pad" />
          </FieldCell>
          <FieldCell>
            <FormInput value={draft.usageLimit} onChangeText={(usageLimit) => patch({ usageLimit })}
              placeholder="Usage limit" keyboardType="number-pad" />
          </FieldCell>
        </FieldRow>
        <DatePickerField label="Starts" value={draft.startsOn}
          onChange={(startsOn) => patch({ startsOn })} placeholder="Choose a start date" />
        <DatePickerField label="Ends" value={draft.endsOn}
          onChange={(endsOn) => patch({ endsOn })} placeholder="Choose an end date"
          hint="The code stops working at the end of this day." />
        <PrimaryButton label="Create code" loading={saving} onPress={() => void create()} />
      </View>
      )}

      {discounts.map((d) => (
        <View key={d.id} style={{ ...card, gap: 6 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <ThemedText type="smallBold" style={{ color: theme.text, flex: 1 }}>{d.code}</ThemedText>
            <StatusPill status={d.status} />
          </View>
          <ThemedText type="small" style={{ color: theme.textSecondary }}>
            {discountSummary(d, formatMinorIn)}
            {d.minimumOrderAmountMinor ? ` · min ${formatMinorIn(d.minimumOrderAmountMinor, d.currencyCode)}` : ""}
            {d.endsAt ? ` · ends ${d.endsAt.slice(0, 10)}` : ""}
          </ThemedText>
          <ThemedText type="small" style={{ color: theme.textSecondary }}>
            Used {d.redemptionCount} time{d.redemptionCount === 1 ? "" : "s"}
            {d.totalUsageLimit != null ? ` of ${d.totalUsageLimit}` : ""}
          </ThemedText>
          {canManage && (d.status === "ACTIVE" || d.status === "PAUSED") ? (
            <PrimaryButton
              label={d.status === "ACTIVE" ? "Pause" : "Activate"}
              variant="secondary"
              onPress={() => void api
                .setDiscountStatus(shopId, d.id, d.status === "ACTIVE" ? "PAUSED" : "ACTIVE")
                .then(() => api.discounts(shopId)).then(onChange)
                .catch((cause: unknown) => appAlert("Could not update",
                  shopActionErrorMessage(cause, "Try again.")))} />
          ) : null}
        </View>
      ))}
      {discounts.length === 0 ? (
        <ThemedText style={{ color: theme.textSecondary }}>No discount codes yet.</ThemedText>
      ) : null}
    </View>
  );
}
