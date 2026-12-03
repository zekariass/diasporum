/**
 * AdsManagerScreen — Ad Manager home dashboard for the signed-in advertiser.
 * Account-level figures are combined only from real per-campaign backend
 * metrics; mixed-currency spend is explicitly identified instead of summed.
 */

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useFocusEffect, useRouter } from "expo-router";

import { ThemedText } from "@/components/themed-text";
import { useSession } from "@/core/session/session-provider";
import { useTheme } from "@/hooks/use-theme";
import { ErrorState } from "@/shared/components/error-state";
import { Avatar } from "@/shared/components/social/avatar";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import { AdManagerFrame } from "../components/ad-manager-navigation";
import {
  AttentionCard,
  CampaignCard,
  MetricCard,
} from "../components/ad-manager-cards";
import { DateRangeSelector } from "../components/date-range-selector";
import { EmptyCard, PillButton, Section, ChipGroup } from "../components/ads-ui";
import { PerformanceChart } from "../components/performance-chart";
import { useAdsAccountFilter, ALL_AD_ACCOUNTS, PERSONAL_AD_ACCOUNT } from "../hooks/ads-account-context";
import { useAdvertiserApi } from "../hooks/use-advertiser-api";
import type { CampaignView, PickOption } from "../types/advertiser-types";
import { formatMinor } from "../utils/ad-money";
import {
  CampaignMetricRow,
  dailySeries,
  currencySpendBreakdown,
  effectiveCpmMinor,
  formatSingleCurrencySpend,
  loadCampaignMetrics,
  parseDateInput,
  presetDateRange,
  summarizeRows,
  type AdDateRange,
} from "../utils/ad-reporting";
import { friendlyAdsMessage } from "../utils/ads-errors";
import { formatCtr } from "../utils/ad-metrics";


function shortDay(value: string): string {
  const date = parseDateInput(value);
  return date ? date.toLocaleDateString(undefined, { day: "numeric", month: "short" }) : value;
}

export default function AdsManagerScreen() {
  const api = useAdvertiserApi();
  const router = useRouter();
  const theme = useTheme();
  const { session } = useSession();
  const [items, setItems] = useState<CampaignView[] | null>(null);
  const [accounts, setAccounts] = useState<PickOption[]>([]);
  const { accountFilter, setAccountFilter } = useAdsAccountFilter();
  const [range, setRange] = useState<AdDateRange>(() => presetDateRange("7d"));
  const [rows, setRows] = useState<CampaignMetricRow[]>([]);
  const [metricsFailed, setMetricsFailed] = useState(false);
  const [metricsLoading, setMetricsLoading] = useState(false);
  const [chartMetric, setChartMetric] = useState<"impressions" | "clicks" | "spend">("impressions");
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [campaignResponse, accountOptions] = await Promise.all([
        api.campaigns(),
        api.advertiserAccounts().catch(() => [] as PickOption[]),
      ]);
      setItems(campaignResponse.items);
      setAccounts(accountOptions);
    } catch (e) {
      setError(friendlyAdsMessage(e, "We couldn't load your advertising dashboard."));
    }
  }, [api]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  // The introduction is a one-time, optional experience. Users who already
  // own campaigns always land directly on the dashboard.
  useEffect(() => {
    if (!items || items.length > 0) return;
    let cancelled = false;
    void AsyncStorage.getItem("ads-manager-intro-seen").then((seen) => {
      if (!cancelled && !seen) router.replace("/(app)/ads/intro" as never);
    }).catch(() => {});
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items]);

  const campaigns = useMemo(() => {
    const all = items ?? [];
    if (accountFilter === ALL_AD_ACCOUNTS) return all;
    if (accountFilter === PERSONAL_AD_ACCOUNT) return all.filter((campaign) => !campaign.businessAccountId);
    return all.filter((campaign) => campaign.businessAccountId === accountFilter);
  }, [items, accountFilter]);
  const campaignKey = campaigns.map((campaign) => campaign.id).join(",");

  useEffect(() => {
    if (!items) return;
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) setMetricsLoading(true);
    });
    loadCampaignMetrics(api, campaigns, range)
      .then((result) => {
        if (cancelled) return;
        setRows(result.rows);
        setMetricsFailed(result.failedCampaignIds.length > 0);
      })
      .catch(() => {
        if (!cancelled) setMetricsFailed(true);
      })
      .finally(() => {
        if (!cancelled) setMetricsLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // campaignKey represents the filtered id set without changing on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, campaignKey, range.from, range.to, items]);

  const summary = useMemo(() => summarizeRows(rows), [rows]);
  const currencies = Array.from(new Set(campaigns.map((campaign) => campaign.currencyCode)));
  const singleCurrency = currencies.length === 1 ? currencies[0] : undefined;
  const spendParts = currencySpendBreakdown(summary.costByCurrency);
  const spend = spendParts.length > 0
    ? spendParts.join(" · ")
    : formatSingleCurrencySpend(summary.costByCurrency, singleCurrency) ?? "—";
  const effectiveCpm = singleCurrency
    ? effectiveCpmMinor(summary.costByCurrency[singleCurrency] ?? 0, summary.impressions)
    : null;
  const series = dailySeries(rows);
  const canChartSpend = !!singleCurrency;
  const chartPoints = series.map((point) => ({
    label: shortDay(point.date),
    value: chartMetric === "impressions" ? point.impressions : chartMetric === "clicks" ? point.clicks : point.costMinor,
  }));
  const topCampaigns = [...campaigns]
    .sort((a, b) => b.totalClicks - a.totalClicks || b.totalImpressions - a.totalImpressions)
    .slice(0, 3);
  const attention = campaigns.filter((campaign) => ["REJECTED", "PENDING_PAYMENT"].includes(campaign.status));
  const profileName = session?.profile?.displayName ?? session?.profile?.username ?? "Account";

  const headerRight = (
    <>
      <Pressable
        onPress={() => router.push("/(app)/notifications" as never)}
        accessibilityRole="button"
        accessibilityLabel="Notifications"
        hitSlop={8}
        style={({ pressed }) => [styles.iconButton, { backgroundColor: theme.backgroundElement }, pressed && styles.pressed]}
      >
        <Ionicons name="notifications-outline" size={20} color={theme.text} />
      </Pressable>
      <Pressable
        onPress={() => router.push("/(app)/(tabs)/profile" as never)}
        accessibilityRole="button"
        accessibilityLabel="Open profile"
      >
        <Avatar name={profileName} mediaId={session?.profile?.avatarMediaId} userId={session?.profile?.id} size={36} />
      </Pressable>
    </>
  );

  return (
    <AdManagerFrame active="home" title="Ad Manager" subtitle="Create, manage and monitor campaigns" headerRight={headerRight}>
      {error ? (
        <View style={styles.state}><ErrorState message={error} onRetry={load} /></View>
      ) : items === null ? (
        <ActivityIndicator style={styles.loading} accessibilityLabel="Loading dashboard" color={theme.primary} />
      ) : items.length === 0 ? (
        <EmptyCard
          icon="megaphone-outline"
          title="Grow your reach"
          message="Create campaigns, choose relevant diaspora communities, and monitor advertising performance from one place."
        >
          <View style={styles.emptyActions}>
            <PillButton label="Create your first campaign" icon="add" onPress={() => router.push("/(app)/ads/campaigns/new" as never)} />
            <PillButton label="How advertising works" variant="outline" onPress={() => router.push("/(app)/ads/intro" as never)} />
          </View>
        </EmptyCard>
      ) : (
        <>
          {accounts.length > 0 ? (
            <Section title="Account" icon="person-circle-outline">
              <ChipGroup
                accessibilityLabel="Advertising account"
                options={[
                  { value: ALL_AD_ACCOUNTS, label: "All accounts", icon: "layers-outline" as const },
                  { value: PERSONAL_AD_ACCOUNT, label: "Myself", icon: "person-outline" as const },
                  ...accounts.map((account) => ({ value: account.id, label: account.label, icon: "storefront-outline" as const })),
                ]}
                selected={[accountFilter]}
                onToggle={setAccountFilter}
              />
            </Section>
          ) : null}

          <View style={styles.sectionHead}>
            <ThemedText style={TextStyles.headline}>Overview</ThemedText>
            {metricsLoading ? <ActivityIndicator size="small" color={theme.primary} /> : null}
          </View>
          <DateRangeSelector value={range} onChange={setRange} />
          <View style={styles.metricsGrid}>
            <MetricCard label="Spend" value={spend} caption={spendParts.length > 1 ? "Shown per currency" : undefined} icon="wallet-outline" />
            <MetricCard label="Impressions" value={summary.impressions.toLocaleString()} icon="eye-outline" />
            <MetricCard label="Clicks" value={Math.max(0, summary.clicks - summary.invalidClicks).toLocaleString()} caption={summary.invalidClicks ? `${summary.invalidClicks} invalid excluded` : undefined} icon="open-outline" />
            <MetricCard label="CTR" value={formatCtr(summary.ctr)} icon="stats-chart-outline" />
            {effectiveCpm !== null && singleCurrency ? (
              <MetricCard label="Effective CPM" value={formatMinor(effectiveCpm, singleCurrency)} caption="Cost per 1,000 impressions" icon="trending-up-outline" />
            ) : null}
          </View>
          {metricsFailed ? (
            <ThemedText style={[TextStyles.caption, { color: theme.warning }]}>Some campaign metrics could not be loaded.</ThemedText>
          ) : null}

          <View style={styles.sectionHead}>
            <ThemedText style={TextStyles.headline}>Performance over time</ThemedText>
            <ChipGroup
              accessibilityLabel="Chart metric"
              options={[
                { value: "impressions", label: "Views" },
                { value: "clicks", label: "Clicks" },
                ...(canChartSpend ? [{ value: "spend", label: "Spend" } as const] : []),
              ]}
              selected={[chartMetric]}
              onToggle={(value) => setChartMetric(value as typeof chartMetric)}
            />
          </View>
          <PerformanceChart points={chartPoints} />

          {attention.length > 0 ? (
            <View style={styles.attentionList}>
              {attention.slice(0, 2).map((campaign) => (
                <AttentionCard
                  key={campaign.id}
                  icon={campaign.status === "REJECTED" ? "alert-circle-outline" : "card-outline"}
                  title={campaign.status === "REJECTED" ? `${campaign.name} was rejected` : `${campaign.name} awaits payment`}
                  message={campaign.status === "REJECTED" ? (campaign.rejectionReason ?? "Open the campaign to review the reason.") : "Payment must be confirmed before delivery can start."}
                  actionLabel="Review"
                  onPress={() => router.push(`/(app)/ads/campaigns/${campaign.id}` as never)}
                />
              ))}
            </View>
          ) : null}

          <View style={styles.sectionHead}>
            <ThemedText style={TextStyles.headline}>Top campaigns</ThemedText>
            <Pressable onPress={() => router.push("/(app)/ads/campaigns" as never)} accessibilityRole="button" accessibilityLabel="View all campaigns" hitSlop={8}>
              <ThemedText style={[TextStyles.buttonSmall, { color: theme.primary }]}>View all</ThemedText>
            </Pressable>
          </View>
          {topCampaigns.length === 0 ? (
            <ThemedText style={TextStyles.body} themeColor="textSecondary">No campaigns in this account context.</ThemedText>
          ) : (
            topCampaigns.map((campaign) => (
              <CampaignCard key={campaign.id} campaign={campaign} onPress={() => router.push(`/(app)/ads/campaigns/${campaign.id}` as never)} />
            ))
          )}

          <View style={[styles.note, { backgroundColor: theme.primarySurface }]}>
            <Ionicons name="information-circle-outline" size={17} color={theme.primaryDark} />
            <ThemedText style={[TextStyles.caption, styles.flex, { color: theme.primaryDark }]}>Reporting is based on each campaign&apos;s timezone. Conversion reporting is not shown because conversion attribution is not implemented.</ThemedText>
          </View>
        </>
      )}
    </AdManagerFrame>
  );
}

const styles = StyleSheet.create({
  state: { minHeight: 360 },
  loading: { paddingVertical: Spacing.five },
  flex: { flex: 1 },
  pressed: { opacity: 0.7 },
  iconButton: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  emptyActions: { gap: Spacing.two, alignSelf: "stretch", marginTop: Spacing.two },
  sectionHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: Spacing.two },
  metricsGrid: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.two },
  attentionList: { gap: Spacing.two },
  note: { flexDirection: "row", alignItems: "flex-start", gap: Spacing.two, borderRadius: BorderRadius.md, padding: Spacing.three - 4 },
});
