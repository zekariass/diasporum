/**
 * CampaignDetailScreen — status, budget, performance, creatives, payments and
 * lifecycle actions for one campaign. Route: /(app)/ads/campaigns/[id].
 */

import React, { useCallback, useState } from "react";
import { ActivityIndicator, Alert, Pressable, StyleSheet, View } from "react-native";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { MediaImage } from "@/features/feed/components/media-image";
import { useTheme } from "@/hooks/use-theme";
import { ErrorState } from "@/shared/components/error-state";
import { PrimaryButton } from "@/shared/components/primary-button";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { AdsShell, InfoRow, Section, StatTile, StatusPill } from "../components/ads-ui";
import { useAdvertiserApi } from "../hooks/use-advertiser-api";
import type {
  CampaignView,
  CreativeView,
  LedgerEntryView,
  MetricRow,
} from "../types/advertiser-types";
import { formatMinor } from "../utils/ad-money";
import { formatCtr, summarizeMetrics } from "../utils/ad-metrics";
import { friendlyAdsMessage } from "../utils/ads-errors";
import {
  CAMPAIGN_STATUS_HINT,
  campaignActions,
  campaignStatusInfo,
  canEditCreative,
  creativeStatusInfo,
} from "../utils/campaign-status";
import { FORMAT_LABELS } from "../utils/creative-form";
import { placementIcon, placementLabel, sourceIcon } from "../utils/ad-labels";

type Action = "submit" | "withdraw" | "pause" | "resume" | "cancel";

const LEDGER_LABELS: Record<string, string> = {
  DEPOSIT: "Payment received",
  SPEND: "Ad spend",
  REFUND: "Refund",
  ADJUSTMENT: "Adjustment",
};

function pricingSummary(c: CampaignView): string {
  if (c.pricingModel === "FIXED_FEE")
    return `Fixed fee ${formatMinor(c.fixedFeeAmountMinor, c.currencyCode)}`;
  const bid = formatMinor(c.bidAmountMinor, c.currencyCode);
  return c.chargeModel === "CPC" ? `${bid} per click` : `${bid} per 1,000 views`;
}

function day(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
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
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const c = await api.campaign(campaignId);
      setCampaign(c);
      // Reporting is secondary: a failure here shouldn't hide the campaign.
      const [m, l] = await Promise.all([
        api.metrics(campaignId).catch(() => ({ items: [] as MetricRow[] })),
        api.ledger(campaignId).catch(() => ({ items: [] as LedgerEntryView[] })),
      ]);
      setMetrics(m.items);
      setLedger(l.items);
    } catch (e) {
      setLoadError(friendlyAdsMessage(e, "We couldn't load this campaign."));
    }
  }, [api, campaignId]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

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

  const remove = async () => {
    setBusy("delete");
    setActionError(null);
    try {
      await api.deleteCampaign(campaignId);
      router.replace("/(app)/ads" as never);
    } catch (e) {
      setActionError(friendlyAdsMessage(e, "We couldn't delete this campaign."));
      setBusy(null);
    }
  };

  const archive = (creative: CreativeView) =>
    confirm(
      "Archive creative",
      `"${creative.name}" will stop showing and can't be edited again.`,
      "Archive",
      () => {
        setBusy(`archive:${creative.id}`);
        setActionError(null);
        void api
          .archiveCreative(creative.id)
          .then(load)
          .catch((e) => setActionError(friendlyAdsMessage(e, "We couldn't archive that creative.")))
          .finally(() => setBusy(null));
      },
    );

  if (loadError) {
    return (
      <AdsShell title="Campaign">
        <View style={styles.state}>
          <ErrorState message={loadError} onRetry={load} />
        </View>
      </AdsShell>
    );
  }
  if (!campaign) {
    return (
      <AdsShell title="Campaign">
        <ActivityIndicator accessibilityLabel="Loading campaign" />
      </AdsShell>
    );
  }

  const c = campaign;
  const status = campaignStatusInfo(c.status);
  const actions = campaignActions(c);
  const { totals, daily } = summarizeMetrics(metrics);
  const creatives = c.creatives.filter((cr) => cr.status !== "ARCHIVED");
  const archivedCount = c.creatives.length - creatives.length;
  const cur = c.currencyCode;
  const disabled = busy !== null;
  const lastDay = new Date(new Date(c.endsAt).getTime() - 1).toISOString();

  const fixed = c.pricingModel === "FIXED_FEE";
  const spentShare =
    !fixed && c.budgetLimitMinor && c.budgetLimitMinor > 0
      ? Math.min(1, Math.max(0, c.totalSpendMinor / c.budgetLimitMinor))
      : null;

  return (
    <AdsShell title={c.name} subtitle="Campaign">
      <View style={[styles.hero, { backgroundColor: theme.background, borderColor: theme.border }]}>
        <View style={styles.heroTop}>
          <View style={[styles.heroIcon, { backgroundColor: theme.primarySurface }]}>
            <Ionicons
              name={c.businessAccountId ? "storefront-outline" : "megaphone-outline"}
              size={20}
              color={theme.primary}
            />
          </View>
          <View style={styles.heroText}>
            <StatusPill label={status.label} tone={status.tone} />
            <View style={styles.metaRow}>
              <Ionicons name="calendar-outline" size={13} color={theme.textSecondary} />
              <ThemedText style={styles.hint} themeColor="textSecondary">
                {day(c.startsAt)} – {day(lastDay)}
              </ThemedText>
            </View>
          </View>
        </View>
        {CAMPAIGN_STATUS_HINT[c.status] ? (
          <ThemedText style={styles.hint}>{CAMPAIGN_STATUS_HINT[c.status]}</ThemedText>
        ) : null}
        {c.status === "REJECTED" && c.rejectionReason ? (
          <View style={[styles.notice, { backgroundColor: theme.errorSurface }]}>
            <View style={styles.metaRow}>
              <Ionicons name="alert-circle" size={14} color={theme.error} />
              <ThemedText style={[styles.noticeTitle, { color: theme.error }]}>Reviewer note</ThemedText>
            </View>
            <ThemedText style={styles.hint}>{c.rejectionReason}</ThemedText>
          </View>
        ) : null}

        {actionError ? (
          <ThemedText style={[styles.error, { color: theme.error }]} accessibilityRole="alert">
            {actionError}
          </ThemedText>
        ) : null}

        <View style={styles.actions}>
          {actions.submit ? (
            <PrimaryButton
              label="Submit for review"
              onPress={() => void run("submit")}
              loading={busy === "submit"}
              disabled={disabled}
            />
          ) : null}
          {actions.resume ? (
            <PrimaryButton
              label="Resume"
              onPress={() => void run("resume")}
              loading={busy === "resume"}
              disabled={disabled}
            />
          ) : null}
          <View style={styles.actionRow}>
            {actions.edit ? (
              <PrimaryButton
                label="Edit campaign"
                variant="secondary"
                onPress={() => router.push(`/(app)/ads/campaigns/${c.id}/edit` as never)}
                disabled={disabled}
                style={styles.actionHalf}
              />
            ) : null}
            {actions.withdraw ? (
              <PrimaryButton
                label="Withdraw from review"
                variant="secondary"
                onPress={() => void run("withdraw")}
                loading={busy === "withdraw"}
                disabled={disabled}
                style={styles.actionHalf}
              />
            ) : null}
            {actions.pause ? (
              <PrimaryButton
                label="Pause"
                variant="secondary"
                onPress={() => void run("pause")}
                loading={busy === "pause"}
                disabled={disabled}
                style={styles.actionHalf}
              />
            ) : null}
          </View>
        </View>
        {c.status === "DRAFT" && !actions.submit ? (
          <View style={[styles.tip, { backgroundColor: theme.primarySurface }]}>
            <Ionicons name="bulb-outline" size={16} color={theme.primaryDark} />
            <ThemedText style={[styles.hint, styles.flex, { color: theme.primaryDark }]}>
              Add a creative below to submit this campaign.
            </ThemedText>
          </View>
        ) : null}
      </View>

      <Section title="Performance" subtitle="Last 30 days" icon="stats-chart-outline">
        <View style={styles.stats}>
          <StatTile icon="eye-outline" label="Views" value={totals.impressions.toLocaleString()} />
          <StatTile
            icon="hand-left-outline"
            label="Clicks"
            value={(totals.clicks - totals.invalidClicks).toLocaleString()}
          />
          <StatTile icon="trending-up-outline" label="Click rate" value={formatCtr(totals.ctr)} />
          <StatTile icon="wallet-outline" label="Spend" value={formatMinor(totals.costMinor, cur)} />
        </View>
        {daily.length > 0 ? (
          <View style={[styles.list, { borderColor: theme.border }]}>
            {daily.slice(0, 14).map((d, i) => (
              <InfoRow
                key={d.date}
                label={day(`${d.date}T12:00:00`)}
                value={`${d.impressions.toLocaleString()} views · ${(d.clicks - d.invalidClicks).toLocaleString()} clicks · ${formatMinor(d.costMinor, cur)}`}
                style={i > 0 ? { ...styles.listRow, borderTopColor: theme.border } : styles.listRowFirst}
              />
            ))}
          </View>
        ) : (
          <ThemedText style={styles.hint} themeColor="textSecondary">
            No activity yet.
          </ThemedText>
        )}
        <ThemedText style={styles.hint} themeColor="textSecondary">
          All time: {c.totalImpressions.toLocaleString()} views, {c.totalClicks.toLocaleString()} clicks.
        </ThemedText>
      </Section>

      <Section title="Budget" icon="wallet-outline">
        {spentShare !== null ? (
          <View style={styles.budgetBar}>
            <View style={styles.budgetHead}>
              <ThemedText style={styles.budgetSpent}>{formatMinor(c.totalSpendMinor, cur)}</ThemedText>
              <ThemedText style={styles.hint} themeColor="textSecondary">
                of {formatMinor(c.budgetLimitMinor, cur)} spent
              </ThemedText>
            </View>
            <View style={[styles.track, { backgroundColor: theme.backgroundElement }]}>
              <View
                style={[styles.bar, { backgroundColor: theme.primary, width: `${spentShare * 100}%` }]}
              />
            </View>
          </View>
        ) : null}
        <InfoRow label="Pricing" value={pricingSummary(c)} />
        {c.budgetLimitMinor != null ? (
          <InfoRow label="Total budget" value={formatMinor(c.budgetLimitMinor, cur)} />
        ) : null}
        {c.dailyBudgetLimitMinor != null ? (
          <InfoRow label="Daily limit" value={formatMinor(c.dailyBudgetLimitMinor, cur)} />
        ) : null}
        <InfoRow label="Funds received" value={formatMinor(c.fundedMinor, cur)} />
        <InfoRow label="Spent" value={formatMinor(c.totalSpendMinor, cur)} />
        <InfoRow label="Remaining" value={formatMinor(c.availableMinor, cur)} />
      </Section>

      <Section title="Schedule & placements" icon="calendar-outline">
        <InfoRow label="Runs" value={`${day(c.startsAt)} – ${day(lastDay)}`} />
        <InfoRow label="Timezone" value={c.timezone} />
        <InfoRow label="Audience rules" value={String(c.targets.length)} />
        {c.frequencyCapCount != null ? (
          <InfoRow
            label="Frequency cap"
            value={`${c.frequencyCapCount}× per ${c.frequencyCapWindowHours}h`}
          />
        ) : null}
        <ThemedText style={styles.subLabel} themeColor="textSecondary">
          Placements
        </ThemedText>
        {c.placements.length === 0 ? (
          <ThemedText style={styles.hint} themeColor="textSecondary">
            None
          </ThemedText>
        ) : (
          <View style={styles.tags}>
            {c.placements.map((code) => (
              <View key={code} style={[styles.tag, { backgroundColor: theme.backgroundElement }]}>
                <Ionicons name={placementIcon(code)} size={13} color={theme.primary} />
                <ThemedText style={styles.tagText}>{placementLabel(code)}</ThemedText>
              </View>
            ))}
          </View>
        )}
      </Section>

      <Section
        title="Creatives"
        subtitle="Edited creatives go back to review and stop showing until approved."
        icon="images-outline"
      >
        {creatives.length === 0 ? (
          <View style={[styles.emptyCreatives, { borderColor: theme.border }]}>
            <Ionicons name="image-outline" size={26} color={theme.textSecondary} />
            <ThemedText style={styles.hint} themeColor="textSecondary">
              No creatives yet.
            </ThemedText>
          </View>
        ) : (
          creatives.map((cr) => {
            const s = creativeStatusInfo(cr.status);
            const editable = canEditCreative(c.status, cr.status);
            const promoted = cr.creativeType === "PROMOTED_CONTENT";
            const visual = creativeVisual(cr);
            return (
              <View key={cr.id} style={[styles.creative, { borderColor: theme.border }]}>
                <View style={styles.creativeTop}>
                  {visual ? (
                    <MediaImage mediaId={visual} style={styles.creativeThumb} />
                  ) : (
                    <View style={[styles.creativeThumb, styles.thumbFallback, { backgroundColor: theme.primarySurface }]}>
                      <Ionicons
                        name={promoted ? sourceIcon(cr.sourceType) : "image-outline"}
                        size={22}
                        color={theme.primary}
                      />
                    </View>
                  )}
                  <View style={styles.creativeBody}>
                    <View style={styles.creativeTitleRow}>
                      <ThemedText style={styles.creativeName} numberOfLines={1}>
                        {cr.name}
                      </ThemedText>
                      <StatusPill label={s.label} tone={s.tone} />
                    </View>
                    <ThemedText style={styles.hint} themeColor="textSecondary">
                      {FORMAT_LABELS[cr.format] ?? cr.format} ·{" "}
                      {promoted ? "Promoted listing" : "Sponsored post"}
                    </ThemedText>
                    {cr.headline ? (
                      <ThemedText style={styles.creativeHeadline} numberOfLines={2}>
                        {cr.headline}
                      </ThemedText>
                    ) : null}
                  </View>
                </View>
                {cr.status === "REJECTED" && cr.rejectionReason ? (
                  <View style={[styles.notice, { backgroundColor: theme.errorSurface }]}>
                    <ThemedText style={[styles.hint, { color: theme.error }]}>
                      {cr.rejectionReason}
                    </ThemedText>
                  </View>
                ) : null}
                {editable ? (
                  <View style={[styles.creativeActions, { borderTopColor: theme.border }]}>
                    <LinkButton
                      label="Edit"
                      icon="create-outline"
                      disabled={disabled}
                      onPress={() =>
                        router.push(
                          `/(app)/ads/campaigns/${c.id}/creative?creativeId=${cr.id}` as never,
                        )
                      }
                    />
                    <LinkButton
                      label="Archive"
                      icon="archive-outline"
                      danger
                      disabled={disabled}
                      onPress={() => archive(cr)}
                    />
                  </View>
                ) : null}
              </View>
            );
          })
        )}
        {archivedCount > 0 ? (
          <ThemedText style={styles.hint} themeColor="textSecondary">
            {archivedCount} archived creative{archivedCount === 1 ? "" : "s"} hidden.
          </ThemedText>
        ) : null}
        {actions.addCreative ? (
          <PrimaryButton
            label="Add creative"
            variant="secondary"
            onPress={() => router.push(`/(app)/ads/campaigns/${c.id}/creative` as never)}
            disabled={disabled}
          />
        ) : null}
      </Section>

      <Section title="Payments" icon="receipt-outline">
        {ledger.length === 0 ? (
          <ThemedText style={styles.hint} themeColor="textSecondary">
            No payments recorded yet.
            {c.status === "PENDING_PAYMENT"
              ? " The Diasporum team will contact you with payment details."
              : ""}
          </ThemedText>
        ) : (
          ledger.map((entry) => (
            <InfoRow
              key={entry.id}
              label={`${LEDGER_LABELS[entry.entryType] ?? entry.entryType} · ${day(entry.createdAt)}`}
              value={formatMinor(entry.amountMinor, entry.currencyCode)}
            />
          ))
        )}
      </Section>

      {actions.cancel || actions.delete ? (
        <View style={styles.actions}>
          {actions.delete ? (
            <PrimaryButton
              label="Delete draft"
              variant="danger"
              loading={busy === "delete"}
              disabled={disabled}
              onPress={() =>
                confirm("Delete campaign", "This draft will be removed permanently.", "Delete", () =>
                  void remove(),
                )
              }
            />
          ) : actions.cancel ? (
            <PrimaryButton
              label="Cancel campaign"
              variant="danger"
              loading={busy === "cancel"}
              disabled={disabled}
              onPress={() =>
                confirm(
                  "Cancel campaign",
                  "Your ads stop immediately and the campaign can't be restarted. Contact the Diasporum team about any unspent funds.",
                  "Cancel campaign",
                  () => void run("cancel"),
                )
              }
            />
          ) : null}
        </View>
      ) : null}
    </AdsShell>
  );
}

/** Media id of the creative's best still image, if any. */
function creativeVisual(cr: CreativeView): string | null {
  for (const role of ["PRIMARY_IMAGE", "THUMBNAIL", "CAROUSEL_IMAGE", "LOGO"]) {
    const hit = cr.assets
      .filter((a) => a.role === role)
      .sort((a, b) => a.displayOrder - b.displayOrder)[0];
    if (hit) return hit.mediaId;
  }
  return null;
}

function LinkButton({
  label,
  icon,
  onPress,
  danger,
  disabled,
}: {
  label: string;
  icon: React.ComponentProps<typeof Ionicons>["name"];
  onPress: () => void;
  danger?: boolean;
  disabled?: boolean;
}) {
  const theme = useTheme();
  const color = danger ? theme.error : theme.primary;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={8}
      style={[styles.linkButton, disabled ? styles.disabled : undefined]}
    >
      <Ionicons name={icon} size={15} color={color} />
      <ThemedText style={[styles.link, { color }]}>{label}</ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  state: { minHeight: 320 },
  flex: { flex: 1 },
  hero: {
    borderRadius: BorderRadius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    padding: Spacing.three,
    gap: Spacing.three - 4,
  },
  heroTop: { flexDirection: "row", alignItems: "center", gap: Spacing.three - 4 },
  heroIcon: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  heroText: { flex: 1, gap: 4 },
  metaRow: { flexDirection: "row", alignItems: "center", gap: 5 },
  hint: { fontSize: 13, lineHeight: 18 },
  notice: { borderRadius: BorderRadius.md, padding: Spacing.two + 2, gap: 4 },
  noticeTitle: { fontSize: 13, lineHeight: 18, fontWeight: "700" },
  tip: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    borderRadius: BorderRadius.md,
    padding: Spacing.two + 2,
  },
  error: { textAlign: "center" },
  actions: { gap: Spacing.two },
  actionRow: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.two },
  actionHalf: { flexGrow: 1, flexBasis: "45%", minWidth: 0, paddingHorizontal: Spacing.three },
  stats: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.two },
  list: { borderWidth: StyleSheet.hairlineWidth, borderRadius: BorderRadius.md, overflow: "hidden" },
  listRowFirst: { paddingHorizontal: Spacing.three - 4, paddingVertical: Spacing.two },
  listRow: {
    paddingHorizontal: Spacing.three - 4,
    paddingVertical: Spacing.two,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  budgetBar: { gap: Spacing.two, marginBottom: Spacing.one },
  budgetHead: { flexDirection: "row", alignItems: "baseline", gap: Spacing.two },
  budgetSpent: { fontSize: 22, lineHeight: 28, fontWeight: "800" },
  track: { height: 8, borderRadius: 4, overflow: "hidden" },
  bar: { height: 8, borderRadius: 4 },
  subLabel: { fontSize: 13, lineHeight: 18, fontWeight: "600", marginTop: Spacing.one },
  tags: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.two },
  tag: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    borderRadius: BorderRadius.full,
    paddingHorizontal: Spacing.two + 2,
    paddingVertical: 5,
  },
  tagText: { fontSize: 13, lineHeight: 18, fontWeight: "600" },
  emptyCreatives: {
    borderWidth: 1,
    borderStyle: "dashed",
    borderRadius: BorderRadius.md,
    padding: Spacing.four,
    alignItems: "center",
    gap: Spacing.one,
  },
  creative: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: BorderRadius.md,
    padding: Spacing.three - 4,
    gap: Spacing.two,
  },
  creativeTop: { flexDirection: "row", gap: Spacing.three - 4 },
  creativeThumb: {
    width: 64,
    height: 64,
    aspectRatio: undefined,
    borderRadius: BorderRadius.md,
  },
  thumbFallback: { alignItems: "center", justifyContent: "center" },
  creativeBody: { flex: 1, gap: 3 },
  creativeTitleRow: { flexDirection: "row", alignItems: "center", gap: Spacing.two },
  creativeName: { flex: 1, fontWeight: "700" },
  creativeHeadline: { fontSize: 14, lineHeight: 19 },
  creativeActions: {
    flexDirection: "row",
    gap: Spacing.four,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: Spacing.two,
  },
  linkButton: { flexDirection: "row", alignItems: "center", gap: 4 },
  link: { fontSize: 14, lineHeight: 20, fontWeight: "700" },
  disabled: { opacity: 0.5 },
});
