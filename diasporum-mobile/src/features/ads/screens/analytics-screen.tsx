/** Cross-campaign analytics built by combining the real per-campaign metrics API. */

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { useFocusEffect } from "expo-router";

import { ThemedText } from "@/components/themed-text";
import { t } from "@/core/i18n";
import { useTheme } from "@/hooks/use-theme";
import { ErrorState } from "@/shared/components/error-state";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import { MetricCard } from "../components/ad-manager-cards";
import { DateRangeSelector } from "../components/date-range-selector";
import { PerformanceChart } from "../components/performance-chart";
import { useAdsAccountFilter, ALL_AD_ACCOUNTS, PERSONAL_AD_ACCOUNT } from "../hooks/ads-account-context";
import { useAdvertiserApi } from "../hooks/use-advertiser-api";
import type { CampaignView } from "../types/advertiser-types";
import { formatCtr } from "../utils/ad-metrics";
import { currencySpendBreakdown, formatSingleCurrencySpend, dailySeries, loadCampaignMetrics, parseDateInput, presetDateRange, summarizeRows, type AdDateRange, type CampaignMetricRow } from "../utils/ad-reporting";
import { friendlyAdsMessage } from "../utils/ads-errors";
import { placementLabel } from "../utils/ad-labels";
import { AdsShell } from "../components/ads-ui";

const TABS = ["Performance", "Placements", "Creatives"] as const;
type Tab = (typeof TABS)[number];
type BreakdownRow = { key: string; label: string; impressions: number; clicks: number; invalidClicks: number; conversions: number; costByCurrency: Record<string, number> };

function labelDate(value: string): string {
  const date = parseDateInput(value);
  return date ? date.toLocaleDateString(undefined, { day: "numeric", month: "short" }) : value;
}
function breakdown(rows: CampaignMetricRow[], keyOf: (row: CampaignMetricRow) => string | null, labelOf: (key: string) => string): BreakdownRow[] {
  const map = new Map<string, BreakdownRow>();
  for (const row of rows) {
    const key = keyOf(row);
    if (!key) continue;
    const current = map.get(key) ?? { key, label: labelOf(key), impressions: 0, clicks: 0, invalidClicks: 0, conversions: 0, costByCurrency: {} };
    current.impressions += row.impressions;
    current.clicks += row.clicks;
    current.invalidClicks += row.invalidClicks;
    current.conversions += row.conversions ?? 0;
    if (row.currencyCode) current.costByCurrency[row.currencyCode] = (current.costByCurrency[row.currencyCode] ?? 0) + row.costMinor;
    map.set(key, current);
  }
  return [...map.values()].sort((a, b) => b.impressions - a.impressions);
}

export default function AdsAnalyticsScreen() {
  const api = useAdvertiserApi();
  const theme = useTheme();
  const { accountFilter } = useAdsAccountFilter();
  const [allCampaigns, setAllCampaigns] = useState<CampaignView[] | null>(null);
  const [rows, setRows] = useState<CampaignMetricRow[]>([]);
  const [range, setRange] = useState<AdDateRange>(() => presetDateRange("30d"));
  const [tab, setTab] = useState<Tab>("Performance");
  const [error, setError] = useState<string | null>(null);
  const [metricsLoading, setMetricsLoading] = useState(false);
  const [metricsFailed, setMetricsFailed] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      setAllCampaigns((await api.campaigns()).items);
    } catch (e) {
      setError(friendlyAdsMessage(e, "We couldn't load analytics."));
    }
  }, [api]);
  useFocusEffect(useCallback(() => void load(), [load]));

  const campaigns = useMemo<CampaignView[] | null>(() => {
    if (!allCampaigns) return null;
    return allCampaigns.filter((campaign) => {
      if (accountFilter === ALL_AD_ACCOUNTS) return true;
      if (accountFilter === PERSONAL_AD_ACCOUNT) return !campaign.businessAccountId;
      return campaign.businessAccountId === accountFilter;
    });
  }, [allCampaigns, accountFilter]);
  const ids = campaigns?.map((campaign) => campaign.id).join(",") ?? "";
  useEffect(() => {
    if (!campaigns) return;
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) setMetricsLoading(true);
    });
    loadCampaignMetrics(api, campaigns, range)
      .then((result) => { if (!cancelled) { setRows(result.rows); setMetricsFailed(result.failedCampaignIds.length > 0); } })
      .finally(() => { if (!cancelled) setMetricsLoading(false); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, ids, range.from, range.to, campaigns]);

  const summary = useMemo(() => summarizeRows(rows), [rows]);
  const spendParts = currencySpendBreakdown(summary.costByCurrency);
  const analyticsCurrencies = Array.from(new Set((campaigns ?? []).map((campaign) => campaign.currencyCode)));
  const spend = spendParts.length > 0
    ? spendParts.join(" · ")
    : formatSingleCurrencySpend(summary.costByCurrency, analyticsCurrencies.length === 1 ? analyticsCurrencies[0] : undefined) ?? "—";
  const points = dailySeries(rows).map((point) => ({ label: labelDate(point.date), value: point.impressions }));
  const creativeNames = useMemo(() => {
    const names: Record<string, string> = {};
    for (const campaign of campaigns ?? []) for (const creative of campaign.creatives) names[creative.id] = `${creative.name} · ${campaign.name}`;
    return names;
  }, [campaigns]);
  const byPlacement = breakdown(rows, (row) => row.placementCode ?? null, placementLabel);
  const byCreative = breakdown(rows, (row) => row.creativeId ?? null, (id) => creativeNames[id] ?? "Creative");

  const renderBreakdown = (items: BreakdownRow[], empty: string) => items.length === 0 ? (
    <ThemedText style={TextStyles.body} themeColor="textSecondary">{empty}</ThemedText>
  ) : (
    <View style={styles.breakdownList}>
      {items.slice(0, 12).map((item) => (
        <View key={item.key} style={[styles.breakdownRow, { borderColor: theme.border }]}>
          <View style={styles.flex}>
            <ThemedText style={TextStyles.name} numberOfLines={1}>{item.label}</ThemedText>
            <ThemedText style={TextStyles.caption} themeColor="textSecondary">{t("adFunds.breakdownLine", { impressions: item.impressions.toLocaleString(), clicks: Math.max(0, item.clicks - item.invalidClicks).toLocaleString(), conversions: item.conversions.toLocaleString() })}</ThemedText>
          </View>
          <ThemedText style={TextStyles.name}>{currencySpendBreakdown(item.costByCurrency).join(" · ") || "—"}</ThemedText>
        </View>
      ))}
    </View>
  );

  return (
    <AdsShell title="Analytics" subtitle="Advertising performance">
      {error ? (
        <View style={styles.state}><ErrorState message={error} onRetry={load} /></View>
      ) : campaigns === null || metricsLoading ? (
        <ActivityIndicator style={styles.loading} accessibilityLabel="Loading analytics" color={theme.brand} />
      ) : campaigns.length === 0 ? (
        <ThemedText style={TextStyles.body} themeColor="textSecondary">Create a campaign to start collecting performance data.</ThemedText>
      ) : (
        <>
          <DateRangeSelector value={range} onChange={setRange} />
          <View style={styles.metricsGrid}>
            <MetricCard label="Spend" value={spend} />
            <MetricCard label="Impressions" value={summary.impressions.toLocaleString()} />
            <MetricCard label="Clicks" value={Math.max(0, summary.clicks - summary.invalidClicks).toLocaleString()} />
            <MetricCard label="CTR" value={formatCtr(summary.ctr)} />
            <MetricCard label={t("adFunds.conversions")} value={summary.conversions.toLocaleString()} />
            <MetricCard label={t("adFunds.conversionRate")} value={formatCtr(summary.conversionRate)} />
          </View>
          {metricsFailed ? <ThemedText style={[TextStyles.caption, { color: theme.warning }]}>Some campaigns could not be included because their metrics failed to load.</ThemedText> : null}
          <View style={styles.tabs}>
            {TABS.map((item) => {
              const selected = tab === item;
              return <Pressable key={item} onPress={() => setTab(item)} accessibilityRole="tab" accessibilityState={{ selected }} accessibilityLabel={item} style={[styles.tab, { borderColor: selected ? theme.brand : theme.border, backgroundColor: selected ? theme.brandSubtle : theme.background }]}><ThemedText style={[TextStyles.buttonSmall, { color: selected ? theme.textOnBrandSubtle : theme.textSecondary }]}>{item}</ThemedText></Pressable>;
            })}
          </View>
          {tab === "Performance" ? (
            <>
              <PerformanceChart points={points} />
              <ThemedText style={TextStyles.caption} themeColor="textSecondary">Daily impressions across all campaigns. Metrics are based on each campaign timezone.</ThemedText>
              <View style={[styles.note, { backgroundColor: theme.brandSubtle }]}><ThemedText style={[TextStyles.caption, { color: theme.textOnBrandSubtle }]}>{t("adFunds.conversionsNote")}</ThemedText></View>
            </>
          ) : tab === "Placements" ? renderBreakdown(byPlacement, "No placement delivery was recorded in this period.") : renderBreakdown(byCreative, "No creative delivery was recorded in this period.")}
        </>
      )}
    </AdsShell>
  );
}

const styles = StyleSheet.create({
  state: { minHeight: 320 },
  loading: { paddingVertical: Spacing.five },
  flex: { flex: 1 },
  metricsGrid: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.two },
  tabs: { flexDirection: "row", gap: Spacing.two },
  tab: { borderWidth: 1, borderRadius: BorderRadius.full, paddingHorizontal: Spacing.three, paddingVertical: 8 },
  note: { borderRadius: BorderRadius.md, padding: Spacing.three - 4 },
  breakdownList: { gap: Spacing.two },
  breakdownRow: { flexDirection: "row", alignItems: "center", gap: Spacing.two, borderWidth: StyleSheet.hairlineWidth, borderRadius: BorderRadius.md, padding: Spacing.three - 4 },
});
