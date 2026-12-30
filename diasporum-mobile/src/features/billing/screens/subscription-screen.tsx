import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { ErrorState } from "@/shared/components/error-state";
import { PrimaryButton } from "@/shared/components/primary-button";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { BillingShell } from "../components/billing-shell";
import { DetailRow } from "../components/detail-row";
import { BenefitList } from "../components/benefit-list";
import { StatusChip } from "../components/status-chip";
import { useBillingApi } from "../hooks/use-billing-api";
import type { MemberBenefits, SubscriptionView } from "../types/billing-types";
import { friendlyBillingMessage } from "../utils/billing-errors";
import {
  arrangementLabel,
  canRenew,
  formatDate,
} from "../utils/billing-format";
import { benefitLines } from "../utils/plan-benefits";
import { t } from "@/core/i18n";
import { TextStyles } from "@/shared/theme/text-styles";

export default function SubscriptionScreen() {
  const api = useBillingApi();
  const router = useRouter();
  const theme = useTheme();
  const [sub, setSub] = useState<SubscriptionView | null>(null);
  const [benefits, setBenefits] = useState<MemberBenefits | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [current, included] = await Promise.all([api.current(), api.benefits().catch(() => null)]);
      setSub(current?.subscription ?? null);
      setBenefits(included);
    } catch (e) {
      setError(friendlyBillingMessage(e, "We couldn't load your subscription."));
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const lines = benefitLines(benefits?.premium ? benefits.benefits : benefits?.offer?.benefits);

  const goPlans = () => router.push("/(app)/billing/plans" as never);
  const goRenew = () =>
    router.push({
      pathname: "/(app)/billing/checkout",
      params: { mode: "renew" },
    } as never);

  return (
    <BillingShell
      title="Subscription"
      backFallback="/(app)/(tabs)/profile"
    >
      {loading ? (
        <ActivityIndicator accessibilityLabel="Loading subscription" />
      ) : error ? (
        <View style={{ minHeight: 280 }}>
          <ErrorState message={error} onRetry={load} />
        </View>
      ) : !sub ? (
        <>
          <ThemedText themeColor="textSecondary">
            You don&apos;t have an active subscription.
          </ThemedText>
          {lines.length > 0 ? (
            <>
              <ThemedText style={TextStyles.headline} accessibilityRole="header">{t("premium.whatItAdds")}</ThemedText>
              <BenefitList lines={lines} />
            </>
          ) : null}
          <PrimaryButton label="Choose a plan" onPress={goPlans} />
        </>
      ) : (
        <>
          <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.borderDefault }]}>
            <StatusChip status={sub.status} />
            <DetailRow label="Plan" value={sub.planDisplayName} emphasized />
            <DetailRow
              label="Billing"
              value={arrangementLabel(sub.billingArrangement)}
            />
            <DetailRow
              label={
                sub.billingArrangement === "PREPAID" ? "Paid through" : "Next renewal"
              }
              value={formatDate(sub.currentPeriodEnd)}
            />
            {sub.cancelAtPeriodEnd ? (
              <ThemedText type="small" themeColor="textSecondary">
                This subscription won&apos;t renew after the current period.
              </ThemedText>
            ) : null}
          </View>

          {benefits?.premium && lines.length > 0 ? (
            <>
              <ThemedText style={TextStyles.headline} accessibilityRole="header">{t("premium.included")}</ThemedText>
              <BenefitList lines={lines} />
            </>
          ) : null}

          {canRenew(sub) ? (
            <PrimaryButton label="Renew for another term" onPress={goRenew} />
          ) : null}
          <PrimaryButton label="View plans" variant="secondary" onPress={goPlans} />
        </>
      )}
    </BillingShell>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: BorderRadius.lg,
    borderWidth: 1,
    padding: Spacing.three,
    gap: Spacing.one,
  },
});
