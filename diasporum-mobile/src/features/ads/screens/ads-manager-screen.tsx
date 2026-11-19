/**
 * AdsManagerScreen — the advertiser's campaigns (personal and every business
 * account they manage), with a create button. Route: /(app)/ads.
 */

import React, { useCallback, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { ErrorState } from "@/shared/components/error-state";
import { PrimaryButton } from "@/shared/components/primary-button";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { AdsShell, ChipGroup, EmptyCard, StatTile, StatusPill } from "../components/ads-ui";
import { useAdvertiserApi } from "../hooks/use-advertiser-api";
import type { CampaignView } from "../types/advertiser-types";
import { formatMinor } from "../utils/ad-money";
import { friendlyAdsMessage } from "../utils/ads-errors";
import {
  campaignStatusInfo,
  filterCampaigns,
  type CampaignFilter,
} from "../utils/campaign-status";

const FILTERS: { value: CampaignFilter; label: string }[] = [
  { value: "ALL", label: "All" },
  { value: "LIVE", label: "Running" },
  { value: "DRAFTS", label: "Drafts & review" },
  { value: "ENDED", label: "Ended" },
];

function dateRange(c: CampaignView): string {
  const fmt = (iso: string) =>
    new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" });
  // endsAt is exclusive; show the last running day.
  const last = new Date(new Date(c.endsAt).getTime() - 1).toISOString();
  return `${fmt(c.startsAt)} – ${fmt(last)}`;
}

function compact(n: number): string {
  return n >= 10_000
    ? new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 }).format(n)
    : n.toLocaleString();
}

function CampaignCard({ c, onPress }: { c: CampaignView; onPress: () => void }) {
  const theme = useTheme();
  const status = campaignStatusInfo(c.status);
  const fixed = c.pricingModel === "FIXED_FEE";
  const spend = fixed
    ? formatMinor(c.fixedFeeAmountMinor, c.currencyCode)
    : `${formatMinor(c.totalSpendMinor, c.currencyCode)} of ${formatMinor(
        c.budgetLimitMinor,
        c.currencyCode,
      )}`;
  const progress =
    !fixed && c.budgetLimitMinor && c.budgetLimitMinor > 0
      ? Math.min(1, Math.max(0, c.totalSpendMinor / c.budgetLimitMinor))
      : null;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${c.name}, ${status.label}`}
      style={({ pressed }) => [
        styles.card,
        { backgroundColor: theme.background, borderColor: theme.border },
        pressed && styles.pressed,
      ]}
    >
      <View style={styles.cardTop}>
        <View style={[styles.cardIcon, { backgroundColor: theme.primarySurface }]}>
          <Ionicons
            name={c.businessAccountId ? "storefront-outline" : "megaphone-outline"}
            size={18}
            color={theme.primary}
          />
        </View>
        <View style={styles.cardTitle}>
          <ThemedText style={styles.name} numberOfLines={1}>
            {c.name}
          </ThemedText>
          <View style={styles.metaRow}>
            <Ionicons name="calendar-outline" size={12} color={theme.textSecondary} />
            <ThemedText style={styles.meta} themeColor="textSecondary">
              {dateRange(c)}
            </ThemedText>
          </View>
        </View>
        <StatusPill label={status.label} tone={status.tone} />
      </View>

      <View style={[styles.cardStats, { borderTopColor: theme.border }]}>
        <View style={styles.cardStat}>
          <ThemedText style={styles.cardStatValue}>{compact(c.totalImpressions)}</ThemedText>
          <ThemedText style={styles.cardStatLabel} themeColor="textSecondary">
            views
          </ThemedText>
        </View>
        <View style={styles.cardStat}>
          <ThemedText style={styles.cardStatValue}>{compact(c.totalClicks)}</ThemedText>
          <ThemedText style={styles.cardStatLabel} themeColor="textSecondary">
            clicks
          </ThemedText>
        </View>
        <View style={[styles.cardStat, styles.cardSpend]}>
          <ThemedText style={styles.cardStatValue} numberOfLines={1}>
            {spend}
          </ThemedText>
          <ThemedText style={styles.cardStatLabel} themeColor="textSecondary">
            {fixed ? "fixed fee" : "spent"}
          </ThemedText>
        </View>
      </View>
      {progress !== null ? (
        <View style={[styles.track, { backgroundColor: theme.backgroundElement }]}>
          <View
            style={[styles.bar, { backgroundColor: theme.primary, width: `${progress * 100}%` }]}
          />
        </View>
      ) : null}
    </Pressable>
  );
}

export default function AdsManagerScreen() {
  const api = useAdvertiserApi();
  const router = useRouter();
  const theme = useTheme();
  const [items, setItems] = useState<CampaignView[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<CampaignFilter>("ALL");

  const load = useCallback(async () => {
    setError(null);
    try {
      setItems((await api.campaigns()).items);
    } catch (e) {
      setError(friendlyAdsMessage(e, "We couldn't load your campaigns."));
    }
  }, [api]);

  // Reload whenever the screen regains focus (after create/edit/actions).
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const create = () => router.push("/(app)/ads/campaigns/new" as never);
  const shown = items ? filterCampaigns(items, filter) : [];
  const running = items ? filterCampaigns(items, "LIVE").length : 0;
  const views = items?.reduce((n, c) => n + c.totalImpressions, 0) ?? 0;
  const clicks = items?.reduce((n, c) => n + c.totalClicks, 0) ?? 0;

  return (
    <AdsShell title="Ads Manager" subtitle="Reach diaspora communities" backFallback="/(app)/(tabs)/profile">
      <View style={[styles.hero, { backgroundColor: theme.primary }]}>
        <View style={styles.heroCircle} />
        <View style={styles.heroIcon}>
          <Ionicons name="megaphone" size={22} color={theme.primary} />
        </View>
        <ThemedText style={styles.heroTitle}>Grow with Diasporum Ads</ThemedText>
        <ThemedText style={styles.heroText}>
          Promote your listings or business to diaspora communities. Every campaign is reviewed
          before it runs.
        </ThemedText>
        <Pressable
          onPress={create}
          accessibilityRole="button"
          accessibilityLabel="Create campaign"
          style={({ pressed }) => [styles.heroButton, pressed && styles.pressed]}
        >
          <Ionicons name="add" size={18} color={theme.primary} />
          <ThemedText style={[styles.heroButtonText, { color: theme.primary }]}>
            Create campaign
          </ThemedText>
        </Pressable>
      </View>

      {error ? (
        <View style={styles.state}>
          <ErrorState message={error} onRetry={load} />
        </View>
      ) : items === null ? (
        <ActivityIndicator accessibilityLabel="Loading campaigns" color={theme.primary} />
      ) : items.length === 0 ? (
        <EmptyCard
          icon="rocket-outline"
          title="No campaigns yet"
          message="Create a campaign, add a creative, and submit it for review."
        >
          <PrimaryButton label="Start your first campaign" onPress={create} style={styles.emptyButton} />
        </EmptyCard>
      ) : (
        <>
          <View style={styles.stats}>
            <StatTile icon="pulse-outline" label="Running" value={String(running)} />
            <StatTile icon="eye-outline" label="Views" value={compact(views)} />
            <StatTile icon="hand-left-outline" label="Clicks" value={compact(clicks)} />
          </View>
          <View style={styles.listHead}>
            <ThemedText style={styles.listTitle}>Your campaigns</ThemedText>
            <ThemedText style={styles.meta} themeColor="textSecondary">
              {items.length}
            </ThemedText>
          </View>
          <ChipGroup options={FILTERS} selected={[filter]} onToggle={setFilter} />
          {shown.length === 0 ? (
            <ThemedText themeColor="textSecondary" style={styles.center}>
              No campaigns in this view.
            </ThemedText>
          ) : (
            shown.map((c) => (
              <CampaignCard
                key={c.id}
                c={c}
                onPress={() => router.push(`/(app)/ads/campaigns/${c.id}` as never)}
              />
            ))
          )}
        </>
      )}
    </AdsShell>
  );
}

const styles = StyleSheet.create({
  state: { minHeight: 280 },
  hero: {
    borderRadius: BorderRadius.lg,
    padding: Spacing.four,
    gap: Spacing.two,
    overflow: "hidden",
  },
  heroCircle: {
    position: "absolute",
    width: 180,
    height: 180,
    borderRadius: 90,
    right: -50,
    top: -60,
    backgroundColor: "rgba(255,255,255,0.12)",
  },
  heroIcon: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: Spacing.one,
  },
  heroTitle: { color: "#FFFFFF", fontSize: 20, lineHeight: 26, fontWeight: "800" },
  heroText: { color: "rgba(255,255,255,0.88)", fontSize: 14, lineHeight: 20 },
  heroButton: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "#FFFFFF",
    borderRadius: BorderRadius.full,
    paddingHorizontal: Spacing.three + 2,
    paddingVertical: Spacing.two + 2,
    marginTop: Spacing.two,
  },
  heroButtonText: { fontSize: 15, lineHeight: 20, fontWeight: "700" },
  emptyButton: { alignSelf: "stretch", marginTop: Spacing.two },
  stats: { flexDirection: "row", gap: Spacing.two },
  listHead: { flexDirection: "row", alignItems: "baseline", gap: Spacing.two, marginTop: Spacing.one },
  listTitle: { fontSize: 18, lineHeight: 24, fontWeight: "800" },
  center: { textAlign: "center", paddingVertical: Spacing.three },
  card: {
    borderRadius: BorderRadius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    padding: Spacing.three,
    gap: Spacing.three - 4,
  },
  cardTop: { flexDirection: "row", alignItems: "center", gap: Spacing.two + 2 },
  cardIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  cardTitle: { flex: 1, gap: 2 },
  name: { fontSize: 16, lineHeight: 22, fontWeight: "700" },
  metaRow: { flexDirection: "row", alignItems: "center", gap: 4 },
  meta: { fontSize: 13, lineHeight: 18 },
  cardStats: {
    flexDirection: "row",
    gap: Spacing.three,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: Spacing.three - 4,
  },
  cardStat: { gap: 0 },
  cardSpend: { flex: 1, alignItems: "flex-end" },
  cardStatValue: { fontSize: 15, lineHeight: 20, fontWeight: "700" },
  cardStatLabel: { fontSize: 12, lineHeight: 16 },
  track: { height: 6, borderRadius: 3, overflow: "hidden" },
  bar: { height: 6, borderRadius: 3 },
  pressed: { opacity: 0.85 },
});
