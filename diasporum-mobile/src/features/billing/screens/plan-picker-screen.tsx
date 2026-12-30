import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, View } from "react-native";
import { useRouter } from "expo-router";

import { ThemedText } from "@/components/themed-text";
import { t } from "@/core/i18n";
import { ErrorState } from "@/shared/components/error-state";
import { BillingShell } from "../components/billing-shell";
import { BenefitList } from "../components/benefit-list";
import { PlanCard, optionKey } from "../components/plan-card";
import { RestorePurchasesButton } from "../components/restore-purchases-button";
import { useBillingApi } from "../hooks/use-billing-api";
import { useRevenueCatPurchase } from "../hooks/use-revenuecat-purchase";
import type { BillingOption, BillingOptionsView, MemberBenefits } from "../types/billing-types";
import { friendlyBillingMessage } from "../utils/billing-errors";
import { formatInterval } from "../utils/billing-format";
import { benefitLines } from "../utils/plan-benefits";
import { savingPercent } from "../utils/plan-terms";
import { TextStyles } from "@/shared/theme/text-styles";

export default function PlanPickerScreen() {
  const api = useBillingApi();
  const router = useRouter();
  const rc = useRevenueCatPurchase();
  const [view, setView] = useState<BillingOptionsView | null>(null);
  const [offer, setOffer] = useState<MemberBenefits["offer"]>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      // The prices are what matters: without the benefits the plan can still be bought.
      const [v, benefits] = await Promise.all([api.options(), api.benefits().catch(() => null)]);
      setView(v);
      setOffer(benefits?.offer ?? null);
      // Preselect the only option, or the term that saves the most.
      const pre: Record<string, string> = {};
      const byPlan = new Map<string, BillingOption[]>();
      for (const o of v.options) {
        byPlan.set(o.planKey, [...(byPlan.get(o.planKey) ?? []), o]);
      }
      byPlan.forEach((opts, planKey) => {
        const best = opts.reduce((a, b) => (savingPercent(b, opts) > savingPercent(a, opts) ? b : a));
        if (opts.length === 1 || savingPercent(best, opts) > 0) pre[planKey] = optionKey(best);
      });
      setSelected(pre);
    } catch (e) {
      setError(friendlyBillingMessage(e, t("premium.plansLoadFailed")));
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const plans = useMemo(() => {
    const map = new Map<string, { name: string; options: BillingOption[] }>();
    for (const rawOpt of view?.options ?? []) {
      let o = rawOpt;
      // Overlay store prices for RevenueCat options on native
      if (o.providerKey === "REVENUECAT" && rc.available) {
        const productId = o.storeProductId ?? o.priceId;
        const pkg = rc.packages.find(
          (p) => p.product.identifier === productId,
        );
        if (pkg) {
          o = {
            ...o,
            // The store charges its own price; compare and show that one.
            amount: pkg.product.price,
            currencyCode: pkg.product.currencyCode,
            storePriceLabel: `${pkg.product.priceString} / ${formatInterval(o.billingInterval, o.intervalCount)}`,
          };
        }
      }
      const entry = map.get(o.planKey) ?? { name: o.planDisplayName, options: [] };
      entry.options.push(o);
      map.set(o.planKey, entry);
    }
    return Array.from(map.entries());
  }, [view, rc.available, rc.packages]);

  const offerLines = benefitLines(offer?.benefits);

  const onContinue = (o: BillingOption) => {
    router.push({
      pathname: "/(app)/billing/checkout",
      params: { priceId: o.priceId, providerKey: o.providerKey },
    } as never);
  };

  return (
    <BillingShell title={t("premium.plansTitle")} backFallback="/(app)/billing">
      {loading ? (
        <ActivityIndicator accessibilityLabel={t("premium.loadingPlans")} />
      ) : error ? (
        <View style={{ minHeight: 280 }}>
          <ErrorState message={error} onRetry={load} />
        </View>
      ) : plans.length === 0 ? (
        <>
          <ThemedText themeColor="textSecondary">{t("premium.noPlans")}</ThemedText>
          {offerLines.length > 0 ? (
            <>
              <ThemedText style={TextStyles.headline} accessibilityRole="header">{t("premium.whatItAdds")}</ThemedText>
              <BenefitList lines={offerLines} />
            </>
          ) : null}
        </>
      ) : (
        <>
          {plans.map(([planKey, plan]) => (
            <PlanCard
              key={planKey}
              planName={plan.name}
              description={offer?.planKey === planKey ? offer.description : null}
              benefits={offer?.planKey === planKey ? benefitLines(offer.benefits) : []}
              options={plan.options}
              selectedKey={selected[planKey] ?? null}
              onSelect={(o) =>
                setSelected((s) => ({ ...s, [planKey]: optionKey(o) }))
              }
              onContinue={onContinue}
            />
          ))}
          <RestorePurchasesButton
            options={view?.options ?? []}
            onRestored={() => router.replace("/(app)/billing" as never)}
          />
        </>
      )}
    </BillingShell>
  );
}
