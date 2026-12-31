/**
 * Campaign performance (Figma "Ads — Performance"): a period switch, four
 * figures compared with the period before, daily impressions and delivery by
 * community, followed by the campaign's status, setup, creatives, audience and
 * billing ledger. Every figure is a server value.
 */

import React, { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Platform, ScrollView, StyleSheet, View } from "react-native";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";

import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { t } from "@/core/i18n";
import { useTheme } from "@/hooks/use-theme";
import { ErrorState } from "@/shared/components/error-state";
import { SegmentedControl } from "@/shared/components/segmented-control";
import { ScreenBar } from "@/shared/components/settings-row";
import { ActionSheet, type ActionSheetItem } from "@/shared/components/social/action-sheet";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import { CampaignStatusBadge, CreativeCard } from "../components/ad-manager-cards";
import { EmptyCard, InfoRow, PillButton, Section } from "../components/ads-ui";
import { ImpressionsChart } from "../components/impressions-chart";
import { StatTile } from "../components/stat-tile";
import { useAdvertiserApi } from "../hooks/use-advertiser-api";
import { useAudienceNames } from "../hooks/use-audience-names";
import type { CampaignView, CreativeView, LedgerEntryView, MetricRow, PickOption } from "../types/advertiser-types";
import { fundableCampaigns, inAppFundingEnabled } from "../utils/ad-funding";
import { formatMinor } from "../utils/ad-money";
import { formatCtr, summarizeMetrics } from "../utils/ad-metrics";
import { friendlyAdsMessage } from "../utils/ads-errors";
import { chargeModelLabel, placementLabel } from "../utils/ad-labels";
import { campaignBudgetMinor, changeLabel, spentFraction } from "../utils/campaign-summary";
import { CAMPAIGN_STATUS_HINT, campaignActions, canEditCreative } from "../utils/campaign-status";
import { byCommunity, compact, impressionBars, periodFor, PERIODS, type Period, type PeriodKey } from "../utils/performance";
import { appAlert } from "@/shared/components/alert-host";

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

const validClicks = (t: { clicks: number; invalidClicks: number }) => Math.max(0, t.clicks - t.invalidClicks);

export default function CampaignDetailScreen() {
  const api = useAdvertiserApi();
  const router = useRouter();
  const theme = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const campaignId = typeof id === "string" ? id : "";
  const [campaign, setCampaign] = useState<CampaignView | null>(null);
  const [key, setKey] = useState<PeriodKey>("7d");
  const [delivery, setDelivery] = useState<{ period: Period; rows: MetricRow[]; failed: boolean } | null>(null);
  const [ledger, setLedger] = useState<LedgerEntryView[]>([]);
  const [interests, setInterests] = useState<PickOption[]>([]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  // Only the newest request may fill the screen when the period is switched quickly.
  const latest = useRef(0);

  const load = useCallback(async () => {
    const request = ++latest.current;
    setLoadError(null);
    try {
      const c = await api.campaign(campaignId);
      const period = periodFor(key, c);
      const [metrics, entries] = await Promise.all([
        api.metrics(campaignId, period.previousFrom ?? period.from, period.to)
          .then((r) => ({ rows: r.items, failed: false }))
          .catch(() => ({ rows: [] as MetricRow[], failed: true })),
        api.ledger(campaignId).catch(() => ({ items: [] as LedgerEntryView[] })),
      ]);
      if (request !== latest.current) return;
      setCampaign(c);
      setDelivery({ period, ...metrics });
      setLedger(entries.items);
    } catch (e) {
      if (request === latest.current) setLoadError(friendlyAdsMessage(e, "We couldn't load this campaign."));
    }
  }, [api, campaignId, key]);
  useFocusEffect(useCallback(() => void load(), [load]));

  const current = delivery ? delivery.rows.filter((r) => r.date >= delivery.period.from) : [];
  const previous = delivery ? delivery.rows.filter((r) => r.date < delivery.period.from) : [];
  const communities = byCommunity(current);
  const names = useAudienceNames(campaign ? [campaign] : [], communities.map((c) => c.communityId));

  const wantsInterests = !!campaign?.targets.some((t) => t.interestId);
  useEffect(() => {
    if (wantsInterests) void api.interests().then(setInterests).catch(() => {});
  }, [api, wantsInterests]);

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
    appAlert(title, message, [
      { text: "Keep", style: "cancel" },
      { text: label, style: "destructive", onPress: onYes },
    ]);
  const cancel = () =>
    confirm("Cancel campaign", "Your ads stop immediately and the campaign can't be restarted. Contact the Diasporum team about any unspent funds.",
      "Cancel campaign", () => void run("cancel"));
  const archive = (creative: CreativeView) =>
    confirm("Archive creative", `"${creative.name}" will stop showing and can't be edited again.`, "Archive", () => {
      setBusy(`archive:${creative.id}`);
      void api.archiveCreative(creative.id).then(load)
        .catch((e) => setActionError(friendlyAdsMessage(e, "We couldn't archive that creative.")))
        .finally(() => setBusy(null));
    });

  if (loadError || !campaign) {
    return (
      <ThemedView style={styles.root}>
        <SafeAreaView style={styles.root} edges={["top", "bottom"]}>
          <ScreenBar title="Campaign" />
          {loadError ? (
            <ErrorState message={loadError} onRetry={load} />
          ) : (
            <ActivityIndicator style={styles.loading} accessibilityLabel="Loading campaign" color={theme.brand} />
          )}
        </SafeAreaView>
      </ThemedView>
    );
  }

  const c = campaign;
  const actions = campaignActions(c);
  const disabled = busy !== null;
  const totals = summarizeMetrics(current).totals;
  const before = summarizeMetrics(previous).totals;
  const period = delivery?.period;
  const versus = period?.previousFrom ? `previous ${period.days} days` : "";
  const compare = (now: number, then: number) => (versus ? changeLabel(now, then, versus) : null);
  const budget = campaignBudgetMinor(c);
  const liveCreatives = c.creatives.filter((creative) => creative.status !== "ARCHIVED");
  const fixed = c.pricingModel === "FIXED_FEE";
  const go = (route: string) => () => router.push(route as never);
  const canFund = inAppFundingEnabled(Platform.OS) && fundableCampaigns([c]).length > 0;
  const addFunds = go(`/(app)/ads/funds?campaignId=${c.id}`);

  const menuActions: ActionSheetItem[] = [
    ...(actions.edit ? [{ key: "edit", label: "Edit campaign", icon: "create-outline" as const, onPress: go(`/(app)/ads/campaigns/${c.id}/edit`) }] : []),
    ...(actions.pause ? [{ key: "pause", label: "Pause campaign", icon: "pause-outline" as const, onPress: () => void run("pause") }] : []),
    ...(actions.resume ? [{ key: "resume", label: "Resume campaign", icon: "play-outline" as const, onPress: () => void run("resume") }] : []),
    ...(actions.withdraw ? [{ key: "withdraw", label: "Withdraw from review", icon: "arrow-undo-outline" as const, onPress: () => void run("withdraw") }] : []),
    { key: "creatives", label: "Creatives", icon: "images-outline" as const, onPress: go(`/(app)/ads/creatives?campaignId=${c.id}`) },
    ...(actions.cancel ? [{ key: "cancel", label: "Cancel campaign", icon: "close-circle-outline" as const, destructive: true, onPress: cancel }] : []),
  ];

  const status = (
    <View style={[styles.status, { borderColor: theme.borderDefault }]}>
      <View style={styles.statusHead}>
        <ThemedText style={[TextStyles.name, styles.flex]}>{c.objective.charAt(0) + c.objective.slice(1).toLowerCase()} · from {day(c.startsAt)}</ThemedText>
        <CampaignStatusBadge status={c.status} />
      </View>
      {CAMPAIGN_STATUS_HINT[c.status] ? <ThemedText style={TextStyles.caption} themeColor="textSecondary">{CAMPAIGN_STATUS_HINT[c.status]}</ThemedText> : null}
      {c.status === "REJECTED" && c.rejectionReason ? (
        <View style={[styles.rejection, { backgroundColor: theme.errorSurface }]}><ThemedText style={[TextStyles.caption, { color: theme.error }]}>{c.rejectionReason}</ThemedText></View>
      ) : null}
      {actionError ? <ThemedText style={[TextStyles.secondary, { color: theme.error }]} accessibilityRole="alert">{actionError}</ThemedText> : null}
      <View style={styles.actionRow}>
        {canFund && c.status === "PENDING_PAYMENT" ? <PillButton label={t("adFunds.entry")} icon="card" onPress={addFunds} disabled={disabled} style={styles.action} /> : null}
        {actions.submit ? <PillButton label="Submit for review" onPress={() => void run("submit")} loading={busy === "submit"} disabled={disabled} style={styles.action} /> : null}
        {actions.resume ? <PillButton label="Resume" icon="play" onPress={() => void run("resume")} loading={busy === "resume"} disabled={disabled} style={styles.action} /> : null}
        {actions.edit ? <PillButton label="Edit campaign" variant="outline" onPress={go(`/(app)/ads/campaigns/${c.id}/edit`)} disabled={disabled} style={styles.action} /> : null}
        {actions.withdraw ? <PillButton label="Withdraw from review" variant="outline" onPress={() => void run("withdraw")} loading={busy === "withdraw"} disabled={disabled} style={styles.action} /> : null}
        {actions.pause ? <PillButton label="Pause" icon="pause" variant="outline" onPress={() => void run("pause")} loading={busy === "pause"} disabled={disabled} style={styles.action} /> : null}
      </View>
    </View>
  );

  return (
    <ThemedView style={styles.root}>
      <SafeAreaView style={styles.root} edges={["top", "bottom"]}>
        <ScreenBar title={c.name} onMore={() => setMenuOpen(true)} />
        <ScrollView contentContainerStyle={styles.content}>
          {c.status !== "ACTIVE" ? status : null}

          <SegmentedControl options={PERIODS.map((p) => ({ value: p.key, label: p.label }))} value={key} onChange={setKey} />

          <View style={styles.tiles}>
            <StatTile label="Impressions" value={compact(totals.impressions)} note={compare(totals.impressions, before.impressions)} good={totals.impressions > before.impressions} />
            <StatTile label="Clicks" value={compact(validClicks(totals))} note={compare(validClicks(totals), validClicks(before))} good={validClicks(totals) > validClicks(before)} />
            <StatTile label="CTR" value={formatCtr(totals.ctr)}
              note={versus && before.ctr !== null ? `${formatCtr(before.ctr)} in ${versus}` : null}
              good={(totals.ctr ?? 0) > (before.ctr ?? Infinity)} />
            <StatTile label="Spend" value={formatMinor(totals.costMinor, c.currencyCode)}
              note={budget ? `${Math.round(spentFraction(c) * 100)}% of budget used` : null} />
          </View>
          {delivery?.failed ? (
            <ThemedText style={[TextStyles.caption, { color: theme.warning }]}>Delivery figures could not be loaded.</ThemedText>
          ) : null}

          {period ? <ImpressionsChart bars={impressionBars(current, period)} grouped={period.days > 14} /> : null}

          {communities.length ? (
            <View style={styles.communities}>
              <ThemedText style={TextStyles.overline} themeColor="textSecondary">BY COMMUNITY</ThemedText>
              {communities.map((row) => (
                <View key={row.communityId} style={styles.communityRow}>
                  <ThemedText style={[TextStyles.secondary, styles.flex]} numberOfLines={1}>{names[row.communityId] ?? "Community"}</ThemedText>
                  <ThemedText style={TextStyles.secondary} themeColor="textSecondary">
                    {compact(row.impressions)} · {formatCtr(row.impressions ? row.clicks / row.impressions : null)} CTR
                  </ThemedText>
                </View>
              ))}
            </View>
          ) : null}

          {c.status === "ACTIVE" ? status : null}

          <Section title="Campaign setup" icon="settings-outline">
            {c.description ? <InfoRow label="Description" value={c.description} /> : null}
            <InfoRow label="Campaign kind" value={c.campaignKind.replace(/_/g, " ").toLowerCase()} />
            <InfoRow label="How you pay" value={chargeModelLabel(c.chargeModel)} />
            <InfoRow label="Schedule" value={`${day(c.startsAt)} – ${day(c.endsAt)}`} />
            <InfoRow label="Timezone" value={c.timezone} />
            {c.frequencyCapCount != null ? <InfoRow label="Viewer limit" value={`at most ${c.frequencyCapCount} times per ${c.frequencyCapWindowHours} hours per person`} /> : null}
            <InfoRow label="Placements" value={c.placements.map(placementLabel).join(", ") || "None"} />
          </Section>

          <Section title="Budget" icon="wallet-outline">
            {fixed ? <InfoRow label="Fixed fee" value={formatMinor(c.fixedFeeAmountMinor, c.currencyCode)} /> : <><InfoRow label="Total budget" value={formatMinor(c.budgetLimitMinor, c.currencyCode)} /><InfoRow label="Daily cap" value={formatMinor(c.dailyBudgetLimitMinor, c.currencyCode)} /><InfoRow label="Rate" value={`${formatMinor(c.bidAmountMinor, c.currencyCode)} ${c.chargeModel === "CPC" ? "per click" : "per 1,000 impressions"}`} /></>}
            <InfoRow label="Funds received" value={formatMinor(c.fundedMinor, c.currencyCode)} />
            <InfoRow label="Spent" value={formatMinor(c.totalSpendMinor, c.currencyCode)} />
            <InfoRow label="Available" value={formatMinor(c.availableMinor, c.currencyCode)} />
            <InfoRow label="All time" value={`${c.totalImpressions.toLocaleString()} impressions · ${c.totalClicks.toLocaleString()} clicks`} />
          </Section>

          <Section title="Your ads" icon="images-outline" right={actions.addCreative ? <PillButton label="Add ad" icon="add" variant="outline" onPress={go(`/(app)/ads/campaigns/${c.id}/creative`)} /> : undefined}>
            {liveCreatives.length === 0 ? <EmptyCard icon="image-outline" title="No creatives yet" message="Add a creative so this campaign can be submitted for review." /> : liveCreatives.map((creative) => (
              <View key={creative.id} style={styles.creativeWrap}>
                <CreativeCard creative={creative} onPress={go(`/(app)/ads/creatives/${creative.id}?campaignId=${c.id}`)} />
                {canEditCreative(c.status, creative.status) ? (
                  <View style={styles.actionRow}>
                    <PillButton label="Edit" variant="outline" onPress={go(`/(app)/ads/campaigns/${c.id}/creative?creativeId=${creative.id}`)} />
                    <PillButton label="Archive" variant="danger" loading={busy === `archive:${creative.id}`} disabled={disabled} onPress={() => archive(creative)} />
                  </View>
                ) : null}
              </View>
            ))}
          </Section>

          <Section title="Audience rules" subtitle="Checked by the server against the community a viewer is browsing." icon="people-outline">
            {c.targets.length === 0 ? <InfoRow label="Rules" value="None" /> : c.targets.map((target) => {
              const targetId = (target.communityId ?? target.countryId ?? target.interestId) as string;
              const name = target.interestId ? interests.find((i) => i.id === targetId)?.label : names[targetId];
              return <InfoRow key={target.id} label={`${target.mode === "INCLUDE" ? "Include" : "Exclude"} · ${target.dimension.replace(/_/g, " ").toLowerCase()}`} value={name ?? "Loading…"} />;
            })}
          </Section>

          <Section title="Billing" subtitle="Payments and spend for this campaign" icon="card-outline" right={canFund ? <PillButton label={t("adFunds.entry")} icon="add" variant="outline" onPress={addFunds} /> : undefined}>
            {ledger.length === 0 ? <ThemedText style={TextStyles.body} themeColor="textSecondary">No transactions recorded yet.{c.status === "PENDING_PAYMENT" && !canFund ? " The Diasporum team will contact you with payment details." : ""}</ThemedText> : ledger.map((entry) => <InfoRow key={entry.id} label={`${LEDGER_LABELS[entry.entryType] ?? entry.entryType} · ${day(entry.createdAt)}${entry.reference ? ` · ${entry.reference}` : ""}${entry.reason ? ` — ${entry.reason}` : ""}`} value={formatMinor(entry.amountMinor, entry.currencyCode)} />)}
          </Section>

          {actions.cancel ? (
            <View style={styles.danger}>
              <PillButton label="Cancel campaign" variant="danger" loading={busy === "cancel"} disabled={disabled} onPress={cancel} />
            </View>
          ) : null}
        </ScrollView>
      </SafeAreaView>
      <ActionSheet visible={menuOpen} onClose={() => setMenuOpen(false)} groups={[menuActions]} />
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  loading: { paddingVertical: Spacing.five },
  content: { paddingHorizontal: Spacing.three, paddingTop: Spacing.two, paddingBottom: Spacing.six, gap: 12 },
  status: { borderWidth: 1, borderRadius: BorderRadius.lg, padding: 12, gap: Spacing.two },
  statusHead: { flexDirection: "row", alignItems: "center", gap: Spacing.two },
  rejection: { borderRadius: BorderRadius.md, padding: Spacing.two + 2 },
  actionRow: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.two },
  action: { flexGrow: 1 },
  tiles: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  communities: { gap: Spacing.one },
  communityRow: { flexDirection: "row", alignItems: "center", gap: Spacing.two, paddingVertical: Spacing.one },
  creativeWrap: { gap: Spacing.two },
  danger: { alignItems: "center", paddingVertical: Spacing.two },
});
