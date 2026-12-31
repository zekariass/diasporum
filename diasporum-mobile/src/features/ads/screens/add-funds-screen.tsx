/**
 * "Add funds": pay for a campaign with one of the billing payment methods of the
 * advertiser's country, or with a pack of views from the app store. The backend decides
 * which, sets what can be paid (FLAT fee in full, or up to the
 * prepaid budget still unfunded) and adds the deposit to the ledger only once it has
 * confirmed the payment itself.
 */

import React, { useCallback, useMemo, useRef, useState } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import * as Crypto from "expo-crypto";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";

import { ThemedText } from "@/components/themed-text";
import { t } from "@/core/i18n";
import { useStoreProducts } from "@/features/billing/hooks/use-store-products";
import { storeName } from "@/features/billing/utils/store";
import { useTheme } from "@/hooks/use-theme";
import { ErrorState } from "@/shared/components/error-state";
import { FormInput } from "@/shared/components/form-input";
import { PrimaryButton } from "@/shared/components/primary-button";
import { handOffPaymentPage } from "@/shared/payments/payment-page-handoff";
import { Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import { AdsShell, ChipGroup, EmptyCard, InfoRow, ListRow, Section } from "../components/ads-ui";
import { BoostPackPicker } from "../components/boost-pack-picker";
import { useAdvertiserApi } from "../hooks/use-advertiser-api";
import type { CampaignView, FundingView } from "../types/advertiser-types";
import {
  checkAmount,
  depositNextStep,
  friendlyFundingMessage,
  fundableCampaigns,
  fundingReasonMessage,
  isFixedAmount,
  pollDepositPayment,
} from "../utils/ad-funding";
import { formatMinor, fromMinor } from "../utils/ad-money";
import { campaignStatusInfo } from "../utils/campaign-status";

type MethodKey = `${string}|${string}`;

export default function AddFundsScreen() {
  const params = useLocalSearchParams<{ campaignId?: string }>();
  const [campaignId, setCampaignId] = useState<string | null>(params.campaignId || null);

  return (
    <AdsShell title={t("adFunds.title")} subtitle={t("adFunds.subtitle")} backFallback="/(app)/ads/billing">
      {campaignId ? (
        <FundCampaign campaignId={campaignId} />
      ) : (
        <CampaignPicker onPick={setCampaignId} />
      )}
    </AdsShell>
  );
}

function CampaignPicker({ onPick }: { onPick: (id: string) => void }) {
  const api = useAdvertiserApi();
  const theme = useTheme();
  const [campaigns, setCampaigns] = useState<CampaignView[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setCampaigns(fundableCampaigns((await api.campaigns()).items));
    } catch (e) {
      setError(friendlyFundingMessage(e, t("adFunds.loadFailed")));
    }
  }, [api]);
  useFocusEffect(useCallback(() => void load(), [load]));

  if (error) return <ErrorState message={error} onRetry={load} />;
  if (campaigns === null) return <ActivityIndicator style={styles.loading} color={theme.brand} />;
  if (campaigns.length === 0) {
    return <EmptyCard icon="card-outline" title={t("adFunds.noneTitle")} message={t("adFunds.noneBody")} />;
  }
  return (
    <Section title={t("adFunds.chooseCampaign")} icon="megaphone-outline">
      {campaigns.map((c) => (
        <ListRow
          key={c.id}
          icon="megaphone-outline"
          title={c.name}
          subtitle={`${campaignStatusInfo(c.status).label} · ${t("adFunds.funded")} ${formatMinor(c.fundedMinor, c.currencyCode)}`}
          onPress={() => onPick(c.id)}
          chevron
        />
      ))}
    </Section>
  );
}

function FundCampaign({ campaignId }: { campaignId: string }) {
  const api = useAdvertiserApi();
  const router = useRouter();
  const theme = useTheme();
  const [funding, setFunding] = useState<FundingView | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [amount, setAmount] = useState("");
  const [amountError, setAmountError] = useState<string | null>(null);
  const [method, setMethod] = useState<MethodKey | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Stable per attempt so a retried request cannot start a second payment.
  const attempt = useRef<string>(Crypto.randomUUID());
  const newAttempt = () => {
    attempt.current = Crypto.randomUUID();
  };

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const view = await api.funding(campaignId);
      setFunding(view);
      setAmount(view.fundable ? fromMinor(view.maxAmountMinor, view.currencyCode) : "");
      const first = view.methods[0];
      setMethod(first && first.methods[0] ? `${first.providerKey}|${first.methods[0]}` : null);
    } catch (e) {
      setLoadError(friendlyFundingMessage(e, t("adFunds.loadFailed")));
    }
  }, [api, campaignId]);
  useFocusEffect(useCallback(() => void load(), [load]));

  const options = useMemo(
    () =>
      (funding?.methods ?? []).flatMap((m) =>
        m.methods.map((code) => ({
          value: `${m.providerKey}|${code}` as MethodKey,
          label: m.methods.length > 1 ? `${m.displayName} · ${code.replace(/_/g, " ").toLowerCase()}` : m.displayName,
          manual: m.requiresManualVerification,
        })),
      ),
    [funding],
  );
  const selected = options.find((o) => o.value === method) ?? null;

  if (loadError) return <ErrorState message={loadError} onRetry={load} />;
  if (!funding) return <ActivityIndicator style={styles.loading} color={theme.brand} />;

  const fixed = isFixedAmount(funding);
  const money = (minor: number) => formatMinor(minor, funding.currencyCode);

  const pay = async () => {
    setError(null);
    const checked = checkAmount(amount, funding);
    setAmountError(checked.error);
    if (checked.amountMinor === null) return;
    if (!selected) {
      setError(t("adFunds.methodRequired"));
      return;
    }
    const [providerKey, code] = selected.value.split("|");
    setSubmitting(true);
    try {
      const checkout = await api.startDeposit(campaignId, {
        amountMinor: checked.amountMinor,
        providerKey,
        method: code,
        idempotencyKey: attempt.current,
      });
      const next = depositNextStep(checkout);
      if (next.kind === "hosted") {
        // The page is handed off in memory; the route carries the payment id only.
        handOffPaymentPage("adDeposit", checkout.paymentId, {
          paymentUrl: next.url,
          paymentReturnUrlPrefix: next.returnUrlPrefix || null,
        });
        router.push({ pathname: "/(app)/ads/funds/checkout", params: { paymentId: checkout.paymentId } } as never);
      } else if (next.kind === "transfer") {
        router.push({
          pathname: "/(app)/ads/funds/transfer",
          params: { paymentId: checkout.paymentId },
        } as never);
      } else {
        router.replace("/(app)/ads/billing" as never);
      }
    } catch (e) {
      setError(friendlyFundingMessage(e, t("adFunds.startFailed")));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <Section title={t("adFunds.campaign")} icon="megaphone-outline">
        <InfoRow label={t("adFunds.funded")} value={money(funding.fundedMinor)} />
        <InfoRow label={t("adFunds.due")} value={money(funding.amountDueMinor)} />
      </Section>
      {!funding.fundable ? (
        <EmptyCard icon="card-outline" title={funding.reason === "AD_CAMPAIGN_FULLY_FUNDED" ? t("adFunds.noneTitle") : t("adFunds.cannotPayTitle")} message={fundingReasonMessage(funding.reason)} />
      ) : funding.payWith === "STORE" ? (
        <StoreFunding funding={funding} />
      ) : (
        <>
          <Section title={t("adFunds.amount", { currency: funding.currencyCode })} icon="cash-outline">
            {fixed ? (
              <ThemedText style={TextStyles.body}>{t("adFunds.amountFixed", { amount: money(funding.maxAmountMinor) })}</ThemedText>
            ) : (
              <FormInput
                label={t("adFunds.amount", { currency: funding.currencyCode })}
                value={amount}
                onChangeText={(v) => {
                  setAmount(v);
                  setAmountError(null);
                  newAttempt();
                }}
                keyboardType="decimal-pad"
                error={amountError}
                hint={t("adFunds.amountRange", { min: money(funding.minAmountMinor), max: money(funding.maxAmountMinor) })}
              />
            )}
          </Section>
          <Section title={t("adFunds.method")} icon="card-outline">
            <ChipGroup
              options={options.map((o) => ({ value: o.value, label: o.label }))}
              selected={method ? [method] : []}
              onToggle={(v) => {
                setMethod(v);
                newAttempt();
              }}
              accessibilityLabel={t("adFunds.method")}
            />
            {selected ? (
              <ThemedText style={TextStyles.caption} themeColor="textSecondary">
                {selected.manual ? t("adFunds.methodManual") : t("adFunds.methodHosted")}
              </ThemedText>
            ) : null}
          </Section>
          {error ? (
            <ThemedText accessibilityRole="alert" style={{ color: theme.error }}>
              {error}
            </ThemedText>
          ) : null}
          <View style={styles.actions}>
            <PrimaryButton label={t("adFunds.pay")} onPress={pay} loading={submitting} />
          </View>
        </>
      )}
    </>
  );
}

/** Buying a pack of views in the App Store or Google Play. */
function StoreFunding({ funding }: { funding: FundingView }) {
  const api = useAdvertiserApi();
  const router = useRouter();
  const theme = useTheme();
  const store = useStoreProducts(funding.packs.map((p) => p.storeProductId));
  // Largest first: it is the one that covers the budget the member asked for.
  const packs = funding.packs.filter((p) => store.products[p.storeProductId]).sort((a, b) => b.views - a.views);
  const [chosen, setChosen] = useState<string | null>(null);
  const [phase, setPhase] = useState<"choose" | "buying" | "paid" | "processing">("choose");
  const [error, setError] = useState<string | null>(null);
  const attempt = useRef<string>(Crypto.randomUUID());
  const pack = packs.find((p) => p.id === chosen) ?? packs[0];

  if (phase === "paid" || phase === "processing") {
    const paid = phase === "paid";
    return (
      <>
        <EmptyCard
          icon={paid ? "checkmark-circle-outline" : "time-outline"}
          title={t(paid ? "adFunds.paidTitle" : "adFunds.processingTitle")}
          message={paid ? t("adFunds.paidBody") : t("adFunds.storeProcessingBody", { store: storeName() })}
        />
        <PrimaryButton label={t("adFunds.done")} onPress={() => router.replace("/(app)/ads/billing" as never)} />
      </>
    );
  }
  if (store.loading) return <ActivityIndicator style={styles.loading} color={theme.brand} />;
  if (!pack) {
    return <EmptyCard icon="card-outline" title={t("adFunds.cannotPayTitle")} message={t("boost.storeUnavailable", { store: storeName() })} />;
  }

  const buy = async () => {
    setError(null);
    setPhase("buying");
    let bought = false;
    try {
      const checkout = await api.startDeposit(funding.campaignId, {
        packId: pack.id,
        providerKey: funding.methods[0]?.providerKey ?? "",
        idempotencyKey: attempt.current,
      });
      bought = checkout.status === "SUCCEEDED" || (await store.purchase(store.products[pack.storeProductId]));
      if (!bought) {
        setPhase("choose");
        return;
      }
      const state = await pollDepositPayment(() => api.confirmDepositPayment(checkout.paymentId));
      setPhase(state.status === "SUCCEEDED" ? "paid" : "processing");
    } catch (e) {
      // Once the store took the money, a failed check only delays the funds.
      if (bought) setPhase("processing");
      else {
        setError(friendlyFundingMessage(e, t("adFunds.startFailed")));
        setPhase("choose");
      }
    }
  };

  return (
    <>
      <Section title={t("adFunds.choosePack")} icon="eye-outline">
        <BoostPackPicker
          packs={packs}
          products={store.products}
          selected={pack.id}
          onSelect={(id) => {
            setChosen(id);
            attempt.current = Crypto.randomUUID();
          }}
        />
      </Section>
      {error ? <ThemedText accessibilityRole="alert" style={{ color: theme.error }}>{error}</ThemedText> : null}
      <PrimaryButton
        label={t("adFunds.buy", { price: store.products[pack.storeProductId].priceString })}
        onPress={() => void buy()}
        loading={phase === "buying"}
      />
    </>
  );
}

const styles = StyleSheet.create({
  loading: { paddingVertical: Spacing.five },
  actions: { gap: Spacing.two },
});
