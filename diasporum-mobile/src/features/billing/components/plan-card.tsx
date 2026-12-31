import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { t } from "@/core/i18n";
import { useTheme } from "@/hooks/use-theme";
import { PrimaryButton } from "@/shared/components/primary-button";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import type { BillingOption } from "../types/billing-types";
import { arrangementLabel, formatAmount } from "../utils/billing-format";
import { providerLabel } from "../utils/store";
import type { BenefitLine } from "../utils/plan-benefits";
import { byTerm, perMonth, savingPercent, termMonths, termName } from "../utils/plan-terms";
import { BenefitList } from "./benefit-list";

export function optionKey(o: BillingOption): string {
  return `${o.priceId}:${o.providerKey}`;
}

interface PlanCardProps {
  planName: string;
  description?: string | null;
  benefits?: readonly BenefitLine[];
  options: BillingOption[];
  selectedKey: string | null;
  onSelect: (o: BillingOption) => void;
  onContinue: (o: BillingOption) => void;
}

/** One plan: what it contains, then how long to pay for (monthly, yearly). */
export function PlanCard({
  planName,
  description,
  benefits = [],
  options,
  selectedKey,
  onSelect,
  onContinue,
}: PlanCardProps) {
  const theme = useTheme();
  const terms = byTerm(options);
  const selected = options.find((o) => optionKey(o) === selectedKey) ?? null;
  // Only name how it is paid when that is part of the choice.
  const sameWay = new Set(options.map((o) => `${o.providerKey}|${o.billingArrangement}`)).size <= 1;

  return (
    <View style={styles.root}>
      <View style={styles.intro}>
        <ThemedText style={TextStyles.title} accessibilityRole="header">{planName}</ThemedText>
        {description ? (
          <ThemedText style={TextStyles.body} themeColor="textSecondary">{description}</ThemedText>
        ) : null}
      </View>
      {benefits.length > 0 ? <BenefitList lines={benefits} /> : null}

      <View style={styles.terms} accessibilityRole="radiogroup">
        {terms.map((o) => {
          const isSel = optionKey(o) === selectedKey;
          const saving = savingPercent(o, options);
          const months = termMonths(o);
          const monthly = perMonth(o);
          const price = o.storePriceLabel?.split(" / ")[0] ?? formatAmount(o.amount, o.currencyCode);
          const each = months && months > 1 && monthly != null
            ? t("premium.perMonthPrice", { price: formatAmount(monthly, o.currencyCode) })
            : null;
          const how = sameWay ? null : `${arrangementLabel(o.billingArrangement)} · ${providerLabel(o.providerKey, o.providerDisplayName)}`;
          return (
            <Pressable
              key={optionKey(o)}
              onPress={() => onSelect(o)}
              accessibilityRole="radio"
              accessibilityState={{ checked: isSel }}
              accessibilityLabel={[
                termName(o), price, each, saving > 0 ? t("premium.save", { percent: saving }) : null, how,
              ].filter(Boolean).join(", ")}
              style={[
                styles.term,
                {
                  borderColor: isSel ? theme.brand : theme.border,
                  backgroundColor: isSel ? theme.brandSubtle : theme.surface,
                },
              ]}
            >
              <Ionicons
                name={isSel ? "radio-button-on" : "radio-button-off"}
                size={22}
                color={isSel ? theme.brand : theme.textSecondary}
              />
              <View style={styles.termCopy}>
                <View style={styles.termTitle}>
                  <ThemedText style={TextStyles.name}>{termName(o)}</ThemedText>
                  {saving > 0 ? (
                    <View style={[styles.saving, { backgroundColor: theme.successSubtle }]}>
                      <ThemedText style={[TextStyles.labelSmall, { color: theme.success }]}>
                        {t("premium.save", { percent: saving })}
                      </ThemedText>
                    </View>
                  ) : null}
                </View>
                {each || how ? (
                  <ThemedText style={TextStyles.caption} themeColor="textSecondary">
                    {[each, how].filter(Boolean).join(" · ")}
                  </ThemedText>
                ) : null}
              </View>
              <ThemedText style={TextStyles.headline}>{price}</ThemedText>
            </Pressable>
          );
        })}
      </View>
      <PrimaryButton
        label={t("common.continue")}
        disabled={!selected}
        onPress={() => selected && onContinue(selected)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: Spacing.four },
  intro: { gap: Spacing.one },
  terms: { gap: Spacing.two },
  term: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two + 4,
    minHeight: 64,
    borderWidth: 1.5,
    borderRadius: BorderRadius.lg,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two + 4,
  },
  termCopy: { flex: 1, gap: 2 },
  termTitle: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: Spacing.two },
  saving: { borderRadius: BorderRadius.full, paddingHorizontal: Spacing.two, paddingVertical: 2 },
});
