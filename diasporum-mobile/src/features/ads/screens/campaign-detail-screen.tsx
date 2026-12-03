/**
 * CampaignDetailScreen — status-aware details, real delivery metrics, creatives,
 * audience rules and the append-only billing ledger for one campaign.
 */

import React, { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { ErrorState } from "@/shared/components/error-state";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import { ActionSheet, type ActionSheetItem } from "../components/action-sheet";
import { CampaignStatusBadge, CreativeCard, MetricCard } from "../components/ad-manager-cards";
import { AdsShell, EmptyCard, InfoRow, PillButton, Section } from "../components/ads-ui";
import { DateRangeSelector } from "../components/date-range-selector";
import { PerformanceChart } from "../components/performance-chart";
import { useAdvertiserApi } from "../hooks/use-advertiser-api";
import type { CampaignView, CreativeView, LedgerEntryView, MetricRow, PickOption } from "../types/advertiser-types";
import { formatMinor } from "../utils/ad-money";
import { formatCtr, summarizeMetrics } from "../utils/ad-metrics";
import { dailySeries, effectiveCpmMinor, parseDateInput, presetDateRange, presetDateRangeInZone, type AdDateRange } from "../utils/ad-reporting";
import { friendlyAdsMessage } from "../utils/ads-errors";
import { chargeModelLabel, placementLabel } from "../utils/ad-labels";
import {
  CAMPAIGN_STATUS_HINT,
  campaignActions,
  canEditCreative,
} from "../utils/campaign-status";

const TABS = ["Overview", "Audience", "Billing", "Activity"] as const;
type Tab = (typeof TABS)[number];
type Action = "submit" | "withdraw" | "pause" | "resume" | "cancel";

const LEDGER_LABELS: Record<string, string> = {
  DEPOSIT: "Deposit",
  SPEND: "Spend",
  REFUND: "Refund",
  ADJUSTMENT: "Adjustment",
};

function day(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}
function shortDay(value: string): string {
  const date = parseDateInput(value);
  return date ? date.toLocaleDateString(undefined, { day: "numeric", month: "short" }) : value;
}

export default function CampaignDetailScreen() {
  const api = useAdvertiserApi();
  const router = useRouter();
  const theme = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const campaignId = typeof id === "string" ? id : "";
  const [campaign, setCampaign] = useState<CampaignView | null>(null);
  const [metrics, setMetrics] = useState<MetricRow[]>([]);
  const [ledger, setLedger] = useState<LedgerEntryView[]>([]);
  const [range, setRange] = useState<AdDateRange>(() => presetDateRange("7d"));
  const rangeTouched = useRef(false);
  const [chartMetric, setChartMetric] = useState<"impressions" | "clicks" | "spend">("impressions");
  const [tab, setTab] = useState<Tab>("Overview");
  const [labels, setLabels] = useState<Record<string, string>>({});
  const [menuOpen, setMenuOpen] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const c = await api.campaign(campaignId);
      setCampaign(c);
      // Metric rows are bucketed in the campaign timezone — re-anchor the
      // untouched default range to that zone so tz-ahead campaigns don't hide
      // today's rows (the initial state is computed in the device zone).
      let from = range.from;
      let to = range.to;
      if (!rangeTouched.current) {
        const zoned = presetDateRangeInZone(range.preset === "custom" ? "7d" : range.preset, c.timezone);
        if (zoned.from !== from || zoned.to !== to) {
          from = zoned.from;
          to = zoned.to;
          setRange(zoned);
        }
      }
      const [metricResult, ledgerResult] = await Promise.all([
        api.metrics(campaignId, from, to).catch(() => ({ items: [] as MetricRow[] })),
        api.ledger(campaignId).catch(() => ({ items: [] as LedgerEntryView[] })),
      ]);
      setMetrics(metricResult.items);
      setLedger(ledgerResult.items);
    } catch (e) {
      setLoadError(friendlyAdsMessage(e, "We couldn't load this campaign."));
    }
  }, [api, campaignId, range.from, range.to]);
  useFocusEffect(useCallback(() => void load(), [load]));

  // Resolve target ids into display labels only for the Audience tab.
  const targetKey = campaign?.targets.map((target) => `${target.dimension}:${target.communityId ?? target.countryId ?? target.interestId}`).join(",") ?? "";
  useEffect(() => {
    if (!campaign || targetKey.length === 0) return;
    let cancelled = false;
    const add = (options: PickOption[]) => {
      if (cancelled) return;
      setLabels((current) => {
        const next = { ...current };
        for (const option of options) next[option.id] = option.label;
        return next;
      });
    };
    if (campaign.targets.some((target) => target.countryId)) void api.countries().then(add).catch(() => {});
    if (campaign.targets.some((target) => target.interestId)) void api.interests().then(add).catch(() => {});
    for (const target of campaign.targets.filter((item) => item.communityId)) {
      const id = target.communityId as string;
      if (!labels[id]) void api.community(id).then((option) => add([option])).catch(() => add([{ id, label: "Community" }]));
    }
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, targetKey]);

  const run = async (action: Action) => {
    setBusy(action);
    setActionError(null);
    try {
      setCampaign(await api.transition(campaignId, action));
    } catch (e) {
      setActionError(friendlyAdsMessage(e, "That didn't work. Please try again."));
    } finally {
      setBusy(null);
    }
  };
  const confirm = (title: string, message: string, label: string, onYes: () => void) =>
    Alert.alert(title, message, [
      { text: "Keep", style: "cancel" },
      { text: label, style: "destructive", onPress: onYes },
    ]);
  const archive = (creative: CreativeView) =>
    confirm("Archive creative", `"${creative.name}" will stop showing and can't be edited again.`, "Archive", () => {
      setBusy(`archive:${creative.id}`);
      void api.archiveCreative(creative.id).then(load).catch((e) => setActionError(friendlyAdsMessage(e, "We couldn't archive that creative."))).finally(() => setBusy(null));
    });

  if (loadError) return <AdsShell title="Campaign details"><View style={styles.state}><ErrorState message={loadError} onRetry={load} /></View></AdsShell>;
  if (!campaign) return <AdsShell title="Campaign details"><ActivityIndicator style={styles.loading} accessibilityLabel="Loading campaign" color={theme.primary} /></AdsShell>;

  const c = campaign;
  const actions = campaignActions(c);
  const disabled = busy !== null;
  const { totals } = summarizeMetrics(metrics);
  const series = dailySeries(metrics);
  const chartPoints = series.map((point) => ({ label: shortDay(point.date), value: chartMetric === "impressions" ? point.impressions : chartMetric === "clicks" ? point.clicks : point.costMinor }));
  const liveCreatives = c.creatives.filter((creative) => creative.status !== "ARCHIVED");
  const endDisplay = c.endsAt;
  const fixed = c.pricingModel === "FIXED_FEE";

  const menuActions: ActionSheetItem[] = [
    ...(actions.edit ? [{ key: "edit", label: "Edit campaign", icon: "create-outline" as const, onPress: () => router.push(`/(app)/ads/campaigns/${c.id}/edit` as never) }] : []),
    ...(actions.pause ? [{ key: "pause", label: "Pause campaign", icon: "pause-outline" as const, onPress: () => void run("pause") }] : []),
    ...(actions.resume ? [{ key: "resume", label: "Resume campaign", icon: "play-outline" as const, onPress: () => void run("resume") }] : []),
    ...(actions.withdraw ? [{ key: "withdraw", label: "Withdraw from review", icon: "arrow-undo-outline" as const, onPress: () => void run("withdraw") }] : []),
    ...(actions.cancel ? [{ key: "cancel", label: "Cancel campaign", icon: "close-circle-outline" as const, destructive: true, onPress: () => confirm("Cancel campaign", "Your ads stop immediately and the campaign can't be restarted.", "Cancel campaign", () => void run("cancel")) }] : []),
  ];

  return (
    <AdsShell
      title="Campaign details"
      subtitle={c.name}
      right={
        <Pressable onPress={() => setMenuOpen(true)} accessibilityRole="button" accessibilityLabel="Campaign actions" hitSlop={8} style={({ pressed }) => [styles.headerAction, pressed && styles.pressed]}>
          <Ionicons name="ellipsis-vertical" size={20} color={theme.text} />
        </Pressable>
      }
    >
      <View style={[styles.hero, { backgroundColor: theme.background, borderColor: theme.border }]}>
        <View style={styles.heroTop}>
          <View style={styles.flex}>
            <ThemedText style={TextStyles.title} numberOfLines={2}>{c.name}</ThemedText>
            <ThemedText style={TextStyles.caption} themeColor="textSecondary">{c.objective.charAt(0) + c.objective.slice(1).toLowerCase()} · Started {day(c.startsAt)}</ThemedText>
          </View>
          <CampaignStatusBadge status={c.status} />
        </View>
        {CAMPAIGN_STATUS_HINT[c.status] ? <ThemedText style={TextStyles.body} themeColor="textSecondary">{CAMPAIGN_STATUS_HINT[c.status]}</ThemedText> : null}
        {c.status === "REJECTED" && c.rejectionReason ? (
          <View style={[styles.rejection, { backgroundColor: theme.errorSurface }]}><ThemedText style={[TextStyles.caption, { color: theme.error }]}>{c.rejectionReason}</ThemedText></View>
        ) : null}
        {actionError ? <ThemedText style={[TextStyles.secondary, { color: theme.error }]} accessibilityRole="alert">{actionError}</ThemedText> : null}
        <View style={styles.actionRow}>
          {actions.submit ? <PillButton label="Submit for review" onPress={() => void run("submit")} loading={busy === "submit"} disabled={disabled} style={styles.action} /> : null}
          {actions.resume ? <PillButton label="Resume" icon="play" onPress={() => void run("resume")} loading={busy === "resume"} disabled={disabled} style={styles.action} /> : null}
          {actions.edit ? <PillButton label="Edit campaign" variant="outline" onPress={() => router.push(`/(app)/ads/campaigns/${c.id}/edit` as never)} disabled={disabled} style={styles.action} /> : null}
          {actions.withdraw ? <PillButton label="Withdraw from review" variant="outline" onPress={() => void run("withdraw")} loading={busy === "withdraw"} disabled={disabled} style={styles.action} /> : null}
          {actions.pause ? <PillButton label="Pause" icon="pause" variant="outline" onPress={() => void run("pause")} loading={busy === "pause"} disabled={disabled} style={styles.action} /> : null}
        </View>
      </View>

      <Section title="Performance" icon="stats-chart-outline" right={<ThemedText style={TextStyles.caption} themeColor="textSecondary">{range.preset === "custom" ? "Custom" : range.preset === "7d" ? "Last 7 days" : range.preset === "30d" ? "Last 30 days" : "Last 90 days"}</ThemedText>}>
        <DateRangeSelector
          value={range}
          timezone={campaign?.timezone}
          onChange={(next) => {
            rangeTouched.current = true;
            setRange(next);
          }}
        />
        <View style={styles.metricGrid}>
          <MetricCard label="Impressions" value={totals.impressions.toLocaleString()} />
          <MetricCard label="Clicks" value={Math.max(0, totals.clicks - totals.invalidClicks).toLocaleString()} />
          <MetricCard label="CTR" value={formatCtr(totals.ctr)} />
          <MetricCard label="Spend" value={formatMinor(totals.costMinor, c.currencyCode)} />
          {effectiveCpmMinor(totals.costMinor, totals.impressions) !== null ? (
            <MetricCard label="Effective CPM" value={formatMinor(effectiveCpmMinor(totals.costMinor, totals.impressions), c.currencyCode)} />
          ) : null}
        </View>
        <View style={styles.chartMetricRow}>
          {(["impressions", "clicks", "spend"] as const).map((value) => (
            <Pressable key={value} onPress={() => setChartMetric(value)} accessibilityRole="button" accessibilityState={{ selected: chartMetric === value }} accessibilityLabel={`Chart ${value}`} style={[styles.chartMetric, { borderColor: chartMetric === value ? theme.primary : theme.border, backgroundColor: chartMetric === value ? theme.primarySurface : theme.background }]}>
              <ThemedText style={[TextStyles.buttonSmall, { color: chartMetric === value ? theme.primaryDark : theme.textSecondary }]}>{value === "spend" ? "Spend" : value}</ThemedText>
            </Pressable>
          ))}
        </View>
        <PerformanceChart points={chartPoints} />
        <ThemedText style={TextStyles.caption} themeColor="textSecondary">All time: {c.totalImpressions.toLocaleString()} impressions · {c.totalClicks.toLocaleString()} clicks. Invalid clicks are excluded from the click total above.</ThemedText>
      </Section>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabs}>
        {TABS.map((item) => {
          const selected = tab === item;
          return (
            <Pressable key={item} onPress={() => setTab(item)} accessibilityRole="tab" accessibilityState={{ selected }} accessibilityLabel={item} style={[styles.tab, { borderColor: selected ? theme.primary : theme.border, backgroundColor: selected ? theme.primarySurface : theme.background }]}>
              <ThemedText style={[TextStyles.buttonSmall, { color: selected ? theme.primaryDark : theme.textSecondary }]}>{item}</ThemedText>
            </Pressable>
          );
        })}
      </ScrollView>

      {tab === "Overview" ? (
        <>
          <Section title="Campaign setup" icon="settings-outline">
            {c.description ? <InfoRow label="Description" value={c.description} /> : null}
            <InfoRow label="Campaign kind" value={c.campaignKind.replace(/_/g, " ").toLowerCase()} />
            <InfoRow label="Objective" value={c.objective.replace(/_/g, " ").toLowerCase()} />
            <InfoRow label="How you pay" value={chargeModelLabel(c.chargeModel)} />
            <InfoRow label="Schedule" value={`${day(c.startsAt)} – ${day(endDisplay)}`} />
            <InfoRow label="Timezone" value={c.timezone} />
            {c.frequencyCapCount != null ? <InfoRow label="Viewer limit" value={`at most ${c.frequencyCapCount} times per ${c.frequencyCapWindowHours} hours per person`} /> : null}
            <InfoRow label="Placements" value={c.placements.map(placementLabel).join(", ") || "None"} />
          </Section>
          <Section title="Budget" icon="wallet-outline">
            {fixed ? <InfoRow label="Fixed fee" value={formatMinor(c.fixedFeeAmountMinor, c.currencyCode)} /> : <><InfoRow label="Total budget" value={formatMinor(c.budgetLimitMinor, c.currencyCode)} /><InfoRow label="Daily cap" value={formatMinor(c.dailyBudgetLimitMinor, c.currencyCode)} /><InfoRow label="Rate" value={`${formatMinor(c.bidAmountMinor, c.currencyCode)} ${c.chargeModel === "CPC" ? "per click" : "per 1,000 impressions"}`} /></>}
            <InfoRow label="Funds received" value={formatMinor(c.fundedMinor, c.currencyCode)} />
            <InfoRow label="Spent" value={formatMinor(c.totalSpendMinor, c.currencyCode)} />
            <InfoRow label="Available" value={formatMinor(c.availableMinor, c.currencyCode)} />
          </Section>

          <Section title="Your ads" icon="images-outline" right={actions.addCreative ? <PillButton label="Add ad" icon="add" variant="outline" onPress={() => router.push(`/(app)/ads/campaigns/${c.id}/creative` as never)} /> : undefined}>
          {liveCreatives.length === 0 ? <EmptyCard icon="image-outline" title="No creatives yet" message="Add a creative so this campaign can be submitted for review." /> : liveCreatives.map((creative) => (
            <View key={creative.id} style={styles.creativeWrap}>
              <CreativeCard creative={creative} campaignName={c.name} onPress={() => router.push(`/(app)/ads/creatives/${creative.id}?campaignId=${c.id}` as never)} onMore={() => router.push(`/(app)/ads/campaigns/${c.id}/creative?creativeId=${creative.id}` as never)} />
              <View style={styles.creativeActions}>
                {canEditCreative(c.status, creative.status) ? <PillButton label="Edit" variant="outline" onPress={() => router.push(`/(app)/ads/campaigns/${c.id}/creative?creativeId=${creative.id}` as never)} /> : null}
                {canEditCreative(c.status, creative.status) ? <PillButton label="Archive" variant="danger" loading={busy === `archive:${creative.id}`} disabled={disabled} onPress={() => archive(creative)} /> : null}
              </View>
            </View>
          ))}
          </Section>
        </>
      ) : null}

      {tab === "Audience" ? (
        <Section title="Audience rules" subtitle="Evaluated against the viewer's browsing community by the backend." icon="people-outline">
          {c.targets.length === 0 ? <InfoRow label="Rules" value="None" /> : c.targets.map((target) => {
            const targetId = (target.communityId ?? target.countryId ?? target.interestId) as string;
            return <InfoRow key={target.id} label={`${target.mode === "INCLUDE" ? "Include" : "Exclude"} · ${target.dimension.replace(/_/g, " ").toLowerCase()}`} value={labels[targetId] ?? "Loading…"} />;
          })}
        </Section>
      ) : null}

      {tab === "Billing" ? (
        <Section title="Billing" subtitle="The budget ledger is append-only." icon="card-outline">
          {ledger.length === 0 ? <ThemedText style={TextStyles.body} themeColor="textSecondary">No transactions recorded yet.{c.status === "PENDING_PAYMENT" ? " The Diasporum team will contact you with payment details." : ""}</ThemedText> : ledger.map((entry) => <InfoRow key={entry.id} label={`${LEDGER_LABELS[entry.entryType] ?? entry.entryType} · ${day(entry.createdAt)}${entry.reference ? ` · ${entry.reference}` : ""}${entry.reason ? ` — ${entry.reason}` : ""}`} value={formatMinor(entry.amountMinor, entry.currencyCode)} />)}
        </Section>
      ) : null}

      {tab === "Activity" ? (
        <EmptyCard icon="time-outline" title="Activity isn't available yet" message="Campaign status history is recorded by the backend, but no advertiser-facing activity endpoint is currently exposed." />
      ) : null}

      {actions.cancel ? (
        <View style={styles.danger}>
          <PillButton label="Cancel campaign" variant="danger" loading={busy === "cancel"} disabled={disabled} onPress={() => confirm("Cancel campaign", "Your ads stop immediately and the campaign can't be restarted. Contact the Diasporum team about any unspent funds.", "Cancel campaign", () => void run("cancel"))} />
        </View>
      ) : null}
      <ActionSheet visible={menuOpen} title={c.name} actions={menuActions} onClose={() => setMenuOpen(false)} />
    </AdsShell>
  );
}

const styles = StyleSheet.create({
  state: { minHeight: 320 },
  loading: { paddingVertical: Spacing.five },
  flex: { flex: 1 },
  pressed: { opacity: 0.7 },
  headerAction: { width: 36, height: 36, alignItems: "center", justifyContent: "center" },
  hero: { borderWidth: StyleSheet.hairlineWidth, borderRadius: BorderRadius.lg, padding: Spacing.three, gap: Spacing.two },
  heroTop: { flexDirection: "row", alignItems: "flex-start", gap: Spacing.two },
  rejection: { borderRadius: BorderRadius.md, padding: Spacing.two + 2 },
  actionRow: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.two },
  action: { flexGrow: 1 },
  metricGrid: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.two },
  chartMetricRow: { flexDirection: "row", gap: Spacing.two },
  chartMetric: { borderWidth: 1, borderRadius: BorderRadius.full, paddingHorizontal: Spacing.three, paddingVertical: 6 },
  tabs: { flexDirection: "row", gap: Spacing.two, paddingVertical: 1 },
  tab: { borderWidth: 1, borderRadius: BorderRadius.full, paddingHorizontal: Spacing.three, paddingVertical: 8 },
  creativeWrap: { gap: Spacing.two },
  creativeActions: { flexDirection: "row", gap: Spacing.two },
  danger: { alignItems: "center", paddingVertical: Spacing.two },
});
