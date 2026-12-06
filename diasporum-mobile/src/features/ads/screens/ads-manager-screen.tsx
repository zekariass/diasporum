/**
 * Ads Manager home (Figma "Ads — Campaigns"): ad balance, the last seven days,
 * status filters and every campaign with its budget. Account figures are
 * combined only from per-campaign server values; currencies are never summed
 * together.
 */

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useFocusEffect, useRouter } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";

import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { AppTabBar } from "@/core/navigation/app-tab-bar";
import { useTheme } from "@/hooks/use-theme";
import { ErrorState } from "@/shared/components/error-state";
import { OptionSheet } from "@/shared/components/option-sheet";
import { ActionSheet } from "@/shared/components/social/action-sheet";
import { ChoiceChip } from "@/shared/components/social/choice-chip";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import { CampaignRow } from "../components/campaign-row";
import { EmptyCard, PillButton } from "../components/ads-ui";
import { StatTile } from "../components/stat-tile";
import { useAdsAccountFilter, ALL_AD_ACCOUNTS, PERSONAL_AD_ACCOUNT } from "../hooks/ads-account-context";
import { useAdvertiserApi } from "../hooks/use-advertiser-api";
import { useAudienceNames } from "../hooks/use-audience-names";
import type { CampaignView, PickOption } from "../types/advertiser-types";
import {
  addDaysInput,
  currencySpendBreakdown,
  dateInput,
  formatSingleCurrencySpend,
  loadCampaignMetrics,
  summarizeRows,
  type CampaignMetricRow,
} from "../utils/ad-reporting";
import { friendlyAdsMessage } from "../utils/ads-errors";
import { changeLabel, HOME_FILTERS, matchesHomeFilter, type HomeFilter } from "../utils/campaign-summary";

/** Unspent funds per currency across the campaigns in view. */
function balanceLabel(campaigns: CampaignView[]): string {
  const byCurrency: Record<string, number> = {};
  for (const c of campaigns) byCurrency[c.currencyCode] = (byCurrency[c.currencyCode] ?? 0) + c.availableMinor;
  const parts = currencySpendBreakdown(byCurrency);
  return parts.length ? parts.join(" · ") : "—";
}

export default function AdsManagerScreen() {
  const api = useAdvertiserApi();
  const router = useRouter();
  const theme = useTheme();
  const [items, setItems] = useState<CampaignView[] | null>(null);
  const [accounts, setAccounts] = useState<PickOption[]>([]);
  const { accountFilter, setAccountFilter } = useAdsAccountFilter();
  const [filter, setFilter] = useState<HomeFilter>("ALL");
  const [rows, setRows] = useState<CampaignMetricRow[] | null>(null);
  const [metricsFailed, setMetricsFailed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [accountsOpen, setAccountsOpen] = useState(false);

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
      setError(friendlyAdsMessage(e, "We couldn't load your campaigns."));
    }
  }, [api]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  // The introduction is a one-time, optional experience. Users who already
  // own campaigns always land directly on their campaigns.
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
    if (accountFilter === PERSONAL_AD_ACCOUNT) return all.filter((c) => !c.businessAccountId);
    return all.filter((c) => c.businessAccountId === accountFilter);
  }, [items, accountFilter]);
  const names = useAudienceNames(campaigns);
  const campaignKey = campaigns.map((c) => c.id).join(",");
  const today = dateInput(new Date());
  const weekStart = addDaysInput(today, -6);

  useEffect(() => {
    if (!items) return;
    let cancelled = false;
    // Two weeks: this one and the one it is compared with.
    loadCampaignMetrics(api, campaigns, { preset: "custom", from: addDaysInput(today, -13), to: today })
      .then((result) => {
        if (cancelled) return;
        setRows(result.rows);
        setMetricsFailed(result.failedCampaignIds.length > 0);
      })
      .catch(() => {
        if (!cancelled) setMetricsFailed(true);
      });
    return () => {
      cancelled = true;
    };
    // campaignKey represents the filtered id set without changing on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, campaignKey, today, items]);

  const week = summarizeRows((rows ?? []).filter((r) => r.date >= weekStart));
  const before = summarizeRows((rows ?? []).filter((r) => r.date < weekStart));
  const currencies = Array.from(new Set(campaigns.map((c) => c.currencyCode)));
  const single = currencies.length === 1 ? currencies[0] : undefined;
  const spendParts = currencySpendBreakdown(week.costByCurrency);
  const spend = spendParts.length > 1
    ? spendParts.join(" · ")
    : (formatSingleCurrencySpend(week.costByCurrency, single) ?? "—");
  const clicks = Math.max(0, week.clicks - week.invalidClicks);
  const clicksBefore = Math.max(0, before.clicks - before.invalidClicks);
  const spendChange = single
    ? changeLabel(week.costByCurrency[single] ?? 0, before.costByCurrency[single] ?? 0)
    : null;

  const accountName = accountFilter === ALL_AD_ACCOUNTS
    ? "All accounts"
    : accountFilter === PERSONAL_AD_ACCOUNT
      ? "Personal"
      : (accounts.find((a) => a.id === accountFilter)?.label ?? "Business account");
  const shown = campaigns.filter((c) => matchesHomeFilter(c, filter));
  const create = () => router.push("/(app)/ads/campaigns/new" as never);
  const go = (route: string) => () => router.push(route as never);

  return (
    <ThemedView style={styles.root}>
      <SafeAreaView style={styles.root} edges={["top"]}>
        <View style={styles.header}>
          <ThemedText style={[TextStyles.largeTitle, styles.flex]} accessibilityRole="header" numberOfLines={1}>
            Ads Manager
          </ThemedText>
          <Pressable onPress={() => setMenuOpen(true)} accessibilityRole="button" accessibilityLabel="More options" style={styles.icon}>
            <Ionicons name="ellipsis-horizontal" size={22} color={theme.text} />
          </Pressable>
          <Pressable
            onPress={create}
            accessibilityRole="button"
            accessibilityLabel="New campaign"
            style={({ pressed }) => [styles.newButton, { backgroundColor: pressed ? theme.brandPressed : theme.brand }]}
          >
            <Ionicons name="add" size={16} color={theme.textOnBrand} />
            <ThemedText style={[TextStyles.labelSmall, { color: theme.textOnBrand }]}>New</ThemedText>
          </Pressable>
        </View>

        {error ? (
          <View style={styles.flex}><ErrorState message={error} onRetry={load} /></View>
        ) : items === null ? (
          <View style={styles.flex}>
            <ActivityIndicator style={styles.loading} accessibilityLabel="Loading campaigns" color={theme.brand} />
          </View>
        ) : (
          <ScrollView style={styles.flex} contentContainerStyle={styles.content}>
            {items.length === 0 ? (
              <View style={styles.pad}>
                <EmptyCard
                  icon="megaphone-outline"
                  title="Reach your community"
                  message="Promote a post or a business to the diaspora communities you choose, and see how it performs."
                >
                  <View style={styles.emptyActions}>
                    <PillButton label="Create your first campaign" icon="add" onPress={create} />
                    <PillButton label="How advertising works" variant="outline" onPress={go("/(app)/ads/intro")} />
                  </View>
                </EmptyCard>
              </View>
            ) : (
              <>
                <View style={[styles.wallet, { backgroundColor: theme.surface }]}>
                  <View style={[styles.walletTile, { backgroundColor: theme.brandSubtle }]}>
                    <Ionicons name="wallet-outline" size={20} color={theme.brand} />
                  </View>
                  <Pressable
                    style={styles.flex}
                    onPress={() => setAccountsOpen(true)}
                    disabled={accounts.length === 0}
                    accessibilityRole={accounts.length ? "button" : undefined}
                    accessibilityLabel={`Ad balance ${balanceLabel(campaigns)}, ${accountName}`}
                  >
                    <ThemedText style={TextStyles.headline}>{balanceLabel(campaigns)}</ThemedText>
                    <View style={styles.accountRow}>
                      <ThemedText style={TextStyles.caption} themeColor="textSecondary" numberOfLines={1}>
                        Ad balance · {accountName}
                      </ThemedText>
                      {accounts.length ? <Ionicons name="chevron-down" size={14} color={theme.textSecondary} /> : null}
                    </View>
                  </Pressable>
                  <Pressable
                    onPress={go("/(app)/ads/billing")}
                    accessibilityRole="button"
                    accessibilityLabel="Billing"
                    style={({ pressed }) => [styles.outline, { backgroundColor: theme.surfaceRaised, borderColor: theme.borderDefault }, pressed && styles.pressed]}
                  >
                    <ThemedText style={TextStyles.labelSmall}>Billing</ThemedText>
                  </Pressable>
                </View>

                <View style={styles.stats}>
                  <StatTile label="Spend · 7 days" value={rows ? spend : "…"} note={spendChange} />
                  <StatTile label="Clicks · 7 days" value={rows ? clicks.toLocaleString() : "…"}
                    note={changeLabel(clicks, clicksBefore)} good={clicks > clicksBefore} />
                </View>
                {metricsFailed ? (
                  <ThemedText style={[TextStyles.caption, styles.pad, { color: theme.warning }]}>
                    Some campaign figures could not be loaded.
                  </ThemedText>
                ) : null}

                <View style={styles.listHead}>
                  <ThemedText style={[TextStyles.headline, styles.flex]} accessibilityRole="header">Campaigns</ThemedText>
                  <ThemedText style={TextStyles.secondary} themeColor="textSecondary">
                    {`${campaigns.length} total`}
                  </ThemedText>
                </View>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.filters} contentContainerStyle={styles.filterRow}>
                  {HOME_FILTERS.map((f) => (
                    <ChoiceChip key={f.value} label={f.label} selected={filter === f.value} onPress={() => setFilter(f.value)} />
                  ))}
                </ScrollView>

                {shown.length === 0 ? (
                  <ThemedText style={[TextStyles.body, styles.pad]} themeColor="textSecondary">
                    No campaigns here.
                  </ThemedText>
                ) : (
                  shown.map((campaign) => (
                    <CampaignRow key={campaign.id} campaign={campaign} names={names}
                      onPress={go(`/(app)/ads/campaigns/${campaign.id}`)} />
                  ))
                )}
              </>
            )}
          </ScrollView>
        )}
      </SafeAreaView>
      <AppTabBar active="profile" />

      <ActionSheet
        visible={menuOpen}
        onClose={() => setMenuOpen(false)}
        groups={[[
          { key: "analytics", label: "Analytics", icon: "stats-chart-outline", onPress: go("/(app)/ads/analytics") },
          { key: "creatives", label: "All creatives", icon: "images-outline", onPress: go("/(app)/ads/creatives") },
          { key: "billing", label: "Billing", icon: "card-outline", onPress: go("/(app)/ads/billing") },
          { key: "more", label: "Accounts and help", icon: "help-circle-outline", onPress: go("/(app)/ads/more") },
        ]]}
      />
      <OptionSheet
        visible={accountsOpen}
        title="Advertising account"
        options={[
          { id: ALL_AD_ACCOUNTS, label: "All accounts" },
          { id: PERSONAL_AD_ACCOUNT, label: "Personal" },
          ...accounts.map((a) => ({ id: a.id, label: a.label })),
        ]}
        value={accountFilter}
        onSelect={(id) => {
          setAccountsOpen(false);
          if (id) setAccountFilter(id);
        }}
        onClose={() => setAccountsOpen(false)}
      />
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  header: { flexDirection: "row", alignItems: "center", gap: Spacing.one, height: 56, paddingHorizontal: Spacing.three },
  icon: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  newButton: { flexDirection: "row", alignItems: "center", gap: 6, height: 36, paddingHorizontal: 14, borderRadius: BorderRadius.full },
  loading: { paddingVertical: Spacing.five },
  content: { paddingTop: 4, paddingBottom: Spacing.four },
  pad: { paddingHorizontal: Spacing.three, paddingTop: Spacing.two },
  emptyActions: { gap: Spacing.two, alignSelf: "stretch", marginTop: Spacing.two },
  wallet: { flexDirection: "row", alignItems: "center", gap: 12, marginHorizontal: Spacing.three, marginBottom: 12, borderRadius: BorderRadius.lg, paddingHorizontal: Spacing.three, paddingVertical: 12 },
  walletTile: { width: 40, height: 40, borderRadius: BorderRadius.md, alignItems: "center", justifyContent: "center" },
  accountRow: { flexDirection: "row", alignItems: "center", gap: 4 },
  outline: { minHeight: 36, justifyContent: "center", paddingHorizontal: 14, borderWidth: 1, borderRadius: BorderRadius.full },
  stats: { flexDirection: "row", gap: 12, paddingHorizontal: Spacing.three },
  listHead: { flexDirection: "row", alignItems: "center", paddingHorizontal: Spacing.three, paddingTop: Spacing.four },
  filters: { flexGrow: 0, flexShrink: 0 },
  filterRow: { gap: Spacing.two, paddingHorizontal: Spacing.three, paddingTop: Spacing.two, paddingBottom: Spacing.two },
  pressed: { opacity: 0.7 },
});
