/**
 * "Budget & pricing" (Figma "Ads — New campaign · Pricing"): the market's rate
 * cards as radio options, the budget, and rows that open audience, schedule,
 * placement and viewer-limit sheets. Prices are the server's; the estimate
 * under the budget is simple division of that budget by that price.
 */
import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { FormInput } from "@/shared/components/form-input";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import type { ChargeModel, PricingOfferView } from "../types/advertiser-types";
import { formatMinor, toMinor } from "../utils/ad-money";
import { billableDays, type CampaignFormErrors, type CampaignFormState } from "../utils/campaign-form";

const OPTIONS: { charge: ChargeModel; title: string; description: string; unit: string }[] = [
  { charge: "FLAT", title: "Fixed daily", description: "A set price for each day of the schedule.", unit: "/ day" },
  { charge: "CPM", title: "Per 1,000 views", description: "Pay for verified views (CPM).", unit: "/ 1k" },
  { charge: "CPC", title: "Per click", description: "Pay only when someone taps through (CPC).", unit: "/ click" },
];

const plural = (n: number, word: string) => `${n.toLocaleString()} ${word}${n === 1 ? "" : "s"}`;

/** What the budget buys at the market rate, or null while it can't be worked out. */
export function budgetEstimate(form: CampaignFormState, pricing: PricingOfferView | null): string | null {
  const rate = pricing?.rates.find((r) => r.chargeModel === form.chargeModel);
  if (!rate || rate.rateMinor <= 0 || form.chargeModel === "FLAT") return null;
  const budget = toMinor(form.budget, rate.currencyCode);
  if (budget === null || budget <= 0) return null;
  const units = Math.floor((budget / rate.rateMinor) * (form.chargeModel === "CPM" ? 1000 : 1));
  const what = plural(units, form.chargeModel === "CPM" ? "impression" : "click");
  const days = billableDays(form);
  return days === null ? `≈ ${what}` : `≈ ${what} · over ${plural(days, "day")}`;
}

export interface SummaryRow {
  key: string;
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  value: string;
  onPress: () => void;
}

export function PricingStep({
  form,
  pricing,
  errors,
  update,
  rows,
}: {
  form: CampaignFormState;
  pricing: PricingOfferView | null;
  errors: CampaignFormErrors;
  update: (patch: Partial<CampaignFormState>) => void;
  rows: SummaryRow[];
}) {
  const theme = useTheme();
  const offered = OPTIONS.flatMap((option) => {
    const rate = pricing?.rates.find((r) => r.chargeModel === option.charge);
    return rate ? [{ ...option, rate }] : [];
  });
  const chosen = offered.find((o) => o.charge === form.chargeModel);
  const currency = chosen?.rate.currencyCode ?? "USD";
  const days = billableDays(form);
  const rowErrors = [
    errors.targets, errors.startDate, errors.endDate, errors.timezone, errors.placements,
    errors.frequencyCapCount, errors.frequencyCapWindowHours,
  ].filter(Boolean) as string[];

  return (
    <View style={styles.root}>
      <View style={styles.group} accessibilityRole="radiogroup">
        <ThemedText style={TextStyles.overline} themeColor="textSecondary">HOW YOU PAY</ThemedText>
        {offered.length === 0 ? (
          <ThemedText style={TextStyles.body} themeColor="textSecondary">
            Advertising pricing isn’t available in your market yet.
          </ThemedText>
        ) : null}
        {offered.map((option) => {
          const selected = option.charge === form.chargeModel;
          const price = formatMinor(option.rate.rateMinor, option.rate.currencyCode);
          return (
            <Pressable
              key={option.charge}
              onPress={() =>
                update(
                  option.charge === "FLAT"
                    ? { pricingModel: "FIXED_FEE" }
                    : { pricingModel: "PREPAID_BUDGET", chargeModel: option.charge },
                )}
              accessibilityRole="radio"
              accessibilityState={{ selected, checked: selected }}
              accessibilityLabel={`${option.title}, ${price} ${option.unit}`}
              style={[
                styles.option,
                selected
                  ? { backgroundColor: theme.brandSubtle, borderColor: theme.brand, borderWidth: 1.5 }
                  : { borderColor: theme.borderDefault },
              ]}
            >
              <View style={[styles.radio, selected ? { borderColor: theme.brand, borderWidth: 6 } : { borderColor: theme.borderStrong }]} />
              <View style={styles.flex}>
                <View style={styles.optionHead}>
                  <ThemedText style={[TextStyles.name, styles.flex]}>{option.title}</ThemedText>
                  <ThemedText style={TextStyles.labelSmall}>{price} {option.unit}</ThemedText>
                </View>
                <ThemedText style={TextStyles.caption} themeColor="textSecondary">{option.description}</ThemedText>
              </View>
            </Pressable>
          );
        })}
      </View>

      {form.chargeModel === "FLAT" ? (
        <View style={[styles.fee, { backgroundColor: theme.surface }]}>
          <ThemedText style={TextStyles.name}>
            Total fee {chosen && days !== null ? formatMinor(chosen.rate.rateMinor * days, currency) : "—"}
          </ThemedText>
          <ThemedText style={TextStyles.caption} themeColor="textSecondary">
            {days === null ? "Set a valid schedule" : `${plural(days, "day")} · one payment covers the whole schedule`}
          </ThemedText>
        </View>
      ) : (
        <View style={styles.group}>
          <FormInput
            label={`Total budget (${currency})`}
            value={form.budget}
            onChangeText={(budget) => update({ budget })}
            error={errors.budget}
            keyboardType="decimal-pad"
            placeholder="0.00"
            hint={budgetEstimate(form, pricing) ?? undefined}
            required
          />
          <FormInput
            label={`Daily budget cap (${currency}, optional)`}
            value={form.dailyBudget}
            onChangeText={(dailyBudget) => update({ dailyBudget })}
            error={errors.dailyBudget}
            keyboardType="decimal-pad"
            placeholder="No daily cap"
          />
        </View>
      )}

      <View style={styles.group}>
        <ThemedText style={TextStyles.overline} themeColor="textSecondary">TARGETING & SCHEDULE</ThemedText>
        <View style={[styles.rows, { borderColor: rowErrors.length ? theme.danger : theme.borderDefault }]}>
          {rows.map((row, index) => (
            <Pressable
              key={row.key}
              onPress={row.onPress}
              accessibilityRole="button"
              accessibilityLabel={`${row.title}, ${row.value}`}
              style={({ pressed }) => [
                styles.row,
                index > 0 && { borderTopWidth: 1, borderTopColor: theme.divider },
                pressed && styles.pressed,
              ]}
            >
              <Ionicons name={row.icon} size={18} color={theme.text} />
              <ThemedText style={TextStyles.name}>{row.title}</ThemedText>
              <ThemedText style={[TextStyles.secondary, styles.value]} themeColor="textSecondary" numberOfLines={1}>
                {row.value}
              </ThemedText>
              <Ionicons name="chevron-forward" size={16} color={theme.textSecondary} />
            </Pressable>
          ))}
        </View>
        {rowErrors.map((message) => (
          <ThemedText key={message} style={[TextStyles.caption, { color: theme.danger }]} accessibilityRole="alert">
            {message}
          </ThemedText>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: Spacing.three },
  group: { gap: Spacing.two },
  flex: { flex: 1 },
  option: { flexDirection: "row", gap: 12, borderWidth: 1, borderRadius: BorderRadius.md, paddingHorizontal: Spacing.three, paddingVertical: 12 },
  optionHead: { flexDirection: "row", alignItems: "center", gap: Spacing.two },
  radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 1.5 },
  fee: { gap: 2, borderRadius: BorderRadius.md, paddingHorizontal: Spacing.three, paddingVertical: 12 },
  rows: { borderWidth: 1, borderRadius: BorderRadius.md, overflow: "hidden" },
  row: { flexDirection: "row", alignItems: "center", gap: 12, padding: 12 },
  value: { flex: 1, textAlign: "right" },
  pressed: { opacity: 0.6 },
});
