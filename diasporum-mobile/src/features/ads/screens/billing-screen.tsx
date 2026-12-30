/**
 * Billing surface: the "Add funds" entry, in-app payments still in progress, and the real
 * append-only ledger of each visible campaign combined.
 */

import React, { useCallback, useMemo, useState } from "react";
import { ActivityIndicator, Platform, StyleSheet, View } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";

import { ThemedText } from "@/components/themed-text";
import { t } from "@/core/i18n";
import { useTheme } from "@/hooks/use-theme";
import { ErrorState } from "@/shared/components/error-state";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import { AdsShell, EmptyCard, InfoRow, ListRow, Section } from "../components/ads-ui";
import { useAdvertiserApi } from "../hooks/use-advertiser-api";
import type { CampaignView, DepositView, LedgerEntryView } from "../types/advertiser-types";
import { depositAction, depositStatusLabel, inAppFundingEnabled, openDeposits } from "../utils/ad-funding";
import { formatMinor } from "../utils/ad-money";
import { friendlyAdsMessage } from "../utils/ads-errors";

const TYPE_LABELS: Record<string, string> = {
  DEPOSIT: "Deposit",
  SPEND: "Spend",
  REFUND: "Refund",
  ADJUSTMENT: "Adjustment",
};
function dateTime(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

type Row = { entry: LedgerEntryView; campaign: CampaignView };

export default function AdsBillingScreen() {
  const api = useAdvertiserApi();
  const theme = useTheme();
  const router = useRouter();
  const funding = inAppFundingEnabled(Platform.OS);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [deposits, setDeposits] = useState<DepositView[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [partial, setPartial] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    setPartial(false);
    try {
      const [campaigns, depositList] = await Promise.all([
        api.campaigns().then((r) => r.items),
        // In-app payments are an addition: the ledger still shows if they fail to load.
        funding ? api.deposits().then((r) => r.items).catch(() => [] as DepositView[]) : Promise.resolve([] as DepositView[]),
      ]);
      setDeposits(openDeposits(depositList));
      const settled = await Promise.allSettled(campaigns.map(async (campaign) => {
        const ledger = await api.ledger(campaign.id);
        return ledger.items.map((entry) => ({ entry, campaign }));
      }));
      const combined: Row[] = [];
      let failed = false;
      for (const result of settled) {
        if (result.status === "fulfilled") combined.push(...result.value);
        else failed = true;
      }
      combined.sort((a, b) => b.entry.createdAt.localeCompare(a.entry.createdAt));
      setRows(combined);
      setPartial(failed);
    } catch (e) {
      setError(friendlyAdsMessage(e, "We couldn't load billing information."));
    }
  }, [api, funding]);
  useFocusEffect(useCallback(() => void load(), [load]));

  const totals = useMemo(() => {
    const totals: Record<string, number> = {};
    for (const row of rows ?? []) totals[row.entry.currencyCode] = (totals[row.entry.currencyCode] ?? 0) + row.entry.amountMinor;
    return totals;
  }, [rows]);

  return (
    <AdsShell title="Billing" subtitle="Append-only campaign ledger">
      {error ? <ErrorState message={error} onRetry={load} /> : rows === null ? <ActivityIndicator style={styles.loading} accessibilityLabel="Loading billing" color={theme.brand} /> : (
        <>
          <View style={[styles.notice, { backgroundColor: theme.brandSubtle }]}>
            <ThemedText style={[TextStyles.caption, { color: theme.primaryDark }]}>{funding ? t("adFunds.ledgerNotice") : t("adFunds.ledgerNoticeUnavailable")}</ThemedText>
          </View>
          {funding ? (
            <Section title={t("adFunds.title")} icon="add-circle-outline">
              <ListRow icon="card-outline" title={t("adFunds.entry")} subtitle={t("adFunds.entryHint")} onPress={() => router.push("/(app)/ads/funds" as never)} chevron />
            </Section>
          ) : null}
          {deposits.length > 0 ? (
            <Section title={t("adFunds.depositsTitle")} subtitle={t("adFunds.depositsSubtitle")} icon="time-outline">
              {deposits.map((deposit) => {
                const action = depositAction(deposit);
                return (
                  <ListRow
                    key={deposit.depositId}
                    icon={action === "proof" ? "document-text-outline" : "hourglass-outline"}
                    title={`${formatMinor(deposit.amountMinor, deposit.currencyCode)} · ${deposit.campaignName}`}
                    subtitle={`${depositStatusLabel(deposit.status)}${deposit.rejectionReason ? ` — ${deposit.rejectionReason}` : ""}${action === "proof" ? ` · ${t("adFunds.sendProof")}` : action === "confirm" ? ` · ${t("adFunds.checkPayment")}` : ""}`}
                    onPress={action === "proof"
                      ? () => router.push({ pathname: "/(app)/ads/funds/transfer", params: { paymentId: deposit.paymentId } } as never)
                      : action === "confirm"
                        ? () => void api.confirmDepositPayment(deposit.paymentId).catch(() => undefined).finally(() => void load())
                        : undefined}
                    chevron={action !== null}
                  />
                );
              })}
            </Section>
          ) : null}
          {partial ? <ThemedText style={[TextStyles.caption, { color: theme.warning }]}>Some campaign ledgers could not be loaded.</ThemedText> : null}
          {rows.length === 0 ? <EmptyCard icon="card-outline" title="No transactions yet" message="Deposits, spend, refunds and adjustments will appear here after billing activity is recorded by the backend." /> : (
            <>
              <Section title="Net ledger movement" subtitle="Grouped by currency; SPEND entries are negative on the backend.">
                {Object.entries(totals).map(([currency, amount]) => <InfoRow key={currency} label={currency} value={formatMinor(amount, currency)} />)}
              </Section>
              <Section title="Transactions">
                {rows.map(({ entry, campaign }) => (
                  <InfoRow
                    key={entry.id}
                    label={`${TYPE_LABELS[entry.entryType] ?? entry.entryType} · ${campaign.name}\n${dateTime(entry.createdAt)}${entry.reference ? ` · ${entry.reference}` : ""}${entry.reason ? `\n${entry.reason}` : ""}`}
                    value={formatMinor(entry.amountMinor, entry.currencyCode)}
                  />
                ))}
              </Section>
            </>
          )}
        </>
      )}
    </AdsShell>
  );
}

const styles = StyleSheet.create({
  loading: { paddingVertical: Spacing.five },
  notice: { borderRadius: BorderRadius.md, padding: Spacing.three - 4 },
});
