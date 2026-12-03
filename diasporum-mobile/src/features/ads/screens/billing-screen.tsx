/** Billing surface combining the real append-only ledger endpoint of each visible campaign. */

import React, { useCallback, useMemo, useState } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { useFocusEffect } from "expo-router";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { ErrorState } from "@/shared/components/error-state";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import { AdManagerFrame } from "../components/ad-manager-navigation";
import { EmptyCard, InfoRow, Section } from "../components/ads-ui";
import { useAdvertiserApi } from "../hooks/use-advertiser-api";
import type { CampaignView, LedgerEntryView } from "../types/advertiser-types";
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
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [partial, setPartial] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    setPartial(false);
    try {
      const campaigns = (await api.campaigns()).items;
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
  }, [api]);
  useFocusEffect(useCallback(() => void load(), [load]));

  const totals = useMemo(() => {
    const totals: Record<string, number> = {};
    for (const row of rows ?? []) totals[row.entry.currencyCode] = (totals[row.entry.currencyCode] ?? 0) + row.entry.amountMinor;
    return totals;
  }, [rows]);

  return (
    <AdManagerFrame active="more" title="Billing" subtitle="Append-only campaign ledger">
      {error ? <ErrorState message={error} onRetry={load} /> : rows === null ? <ActivityIndicator style={styles.loading} accessibilityLabel="Loading billing" color={theme.primary} /> : (
        <>
          <View style={[styles.notice, { backgroundColor: theme.primarySurface }]}>
            <ThemedText style={[TextStyles.caption, { color: theme.primaryDark }]}>Ledger entries cannot be edited or deleted. In-app deposits, refunds and payment checkout are not currently available.</ThemedText>
          </View>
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
    </AdManagerFrame>
  );
}

const styles = StyleSheet.create({
  loading: { paddingVertical: Spacing.five },
  notice: { borderRadius: BorderRadius.md, padding: Spacing.three - 4 },
});
