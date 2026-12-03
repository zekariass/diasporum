/** Campaign list with search, exact backend-status filters and status-aware actions. */

import React, { useCallback, useMemo, useState } from "react";
import { ActivityIndicator, Alert, Pressable, StyleSheet, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { ErrorState } from "@/shared/components/error-state";
import { Sheet } from "@/shared/components/sheet";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import { AdManagerFrame } from "../components/ad-manager-navigation";
import { CampaignCard } from "../components/ad-manager-cards";
import { ActionSheet, type ActionSheetItem } from "../components/action-sheet";
import { ChipGroup, EmptyCard, PillButton } from "../components/ads-ui";
import { useAdsAccountFilter, ALL_AD_ACCOUNTS, PERSONAL_AD_ACCOUNT } from "../hooks/ads-account-context";
import { useAdvertiserApi } from "../hooks/use-advertiser-api";
import type { CampaignStatus, CampaignView } from "../types/advertiser-types";
import { friendlyAdsMessage } from "../utils/ads-errors";
import { CAMPAIGN_STATUS, campaignActions, campaignStatusInfo } from "../utils/campaign-status";

const QUICK: { value: string; label: string }[] = [
  { value: "ALL", label: "All" },
  { value: "ACTIVE", label: "Active" },
  { value: "PAUSED", label: "Paused" },
  { value: "COMPLETED", label: "Completed" },
];
const STATUSES = Object.keys(CAMPAIGN_STATUS) as CampaignStatus[];

export default function CampaignListScreen() {
  const api = useAdvertiserApi();
  const router = useRouter();
  const theme = useTheme();
  const { accountFilter } = useAdsAccountFilter();
  const [items, setItems] = useState<CampaignView[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const [status, setStatus] = useState("ALL");
  const [menuCampaign, setMenuCampaign] = useState<CampaignView | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setItems((await api.campaigns()).items);
    } catch (e) {
      setError(friendlyAdsMessage(e, "We couldn't load your campaigns."));
    }
  }, [api]);
  useFocusEffect(useCallback(() => void load(), [load]));

  const accountItems = useMemo(() => (items ?? []).filter((campaign) => {
    if (accountFilter === ALL_AD_ACCOUNTS) return true;
    if (accountFilter === PERSONAL_AD_ACCOUNT) return !campaign.businessAccountId;
    return campaign.businessAccountId === accountFilter;
  }), [items, accountFilter]);

  const shown = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return accountItems.filter((campaign) => {
      if (status !== "ALL" && campaign.status !== status) return false;
      return !needle || campaign.name.toLowerCase().includes(needle);
    });
  }, [accountItems, query, status]);

  const transition = async (campaign: CampaignView, action: "pause" | "resume" | "cancel") => {
    setBusy(campaign.id);
    try {
      await api.transition(campaign.id, action);
      await load();
    } catch (e) {
      setError(friendlyAdsMessage(e, "That campaign action didn't work."));
    } finally {
      setBusy(null);
    }
  };
  const confirmCancel = (campaign: CampaignView) =>
    Alert.alert("Cancel campaign", "Your ads stop immediately and the campaign can't be restarted.", [
      { text: "Keep", style: "cancel" },
      { text: "Cancel campaign", style: "destructive", onPress: () => void transition(campaign, "cancel") },
    ]);

  const actionsFor = (campaign: CampaignView): ActionSheetItem[] => {
    const allowed = campaignActions(campaign);
    return [
      { key: "view", label: "View details", icon: "eye-outline", onPress: () => router.push(`/(app)/ads/campaigns/${campaign.id}` as never) },
      ...(allowed.edit ? [{ key: "edit", label: "Edit campaign", icon: "create-outline" as const, onPress: () => router.push(`/(app)/ads/campaigns/${campaign.id}/edit` as never) }] : []),
      ...(allowed.pause ? [{ key: "pause", label: "Pause campaign", icon: "pause-outline" as const, onPress: () => void transition(campaign, "pause") }] : []),
      ...(allowed.resume ? [{ key: "resume", label: "Resume campaign", icon: "play-outline" as const, onPress: () => void transition(campaign, "resume") }] : []),
      ...(allowed.cancel ? [{ key: "cancel", label: "Cancel campaign", icon: "close-circle-outline" as const, destructive: true, onPress: () => confirmCancel(campaign) }] : []),
    ];
  };

  const headerRight = (
    <>
      <Pressable onPress={() => setSearchOpen((open) => !open)} accessibilityRole="button" accessibilityLabel="Search campaigns" hitSlop={8} style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}>
        <Ionicons name="search" size={21} color={theme.text} />
      </Pressable>
      <Pressable onPress={() => setFilterOpen(true)} accessibilityRole="button" accessibilityLabel="Filter campaigns" hitSlop={8} style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}>
        <Ionicons name="funnel-outline" size={21} color={theme.text} />
      </Pressable>
    </>
  );

  return (
    <AdManagerFrame active="campaigns" title="Campaigns" subtitle="Manage every campaign" headerRight={headerRight}>
      {searchOpen ? (
        <View style={[styles.search, { borderColor: theme.border, backgroundColor: theme.backgroundElement }]}>
          <Ionicons name="search" size={17} color={theme.textSecondary} />
          <TextInput value={query} onChangeText={setQuery} placeholder="Search campaign names" placeholderTextColor={theme.textSecondary} autoCapitalize="none" accessibilityLabel="Search campaign names" style={[styles.searchInput, { color: theme.text }]} />
          {query ? (
            <Pressable onPress={() => setQuery("")} accessibilityLabel="Clear search" accessibilityRole="button"><Ionicons name="close-circle" size={18} color={theme.textSecondary} /></Pressable>
          ) : null}
        </View>
      ) : null}
      <ChipGroup accessibilityLabel="Campaign status filter" options={QUICK} selected={[status]} onToggle={(value) => setStatus(value)} />
      {error ? (
        <View style={styles.state}><ErrorState message={error} onRetry={load} /></View>
      ) : items === null || busy ? (
        <ActivityIndicator style={styles.loading} accessibilityLabel="Loading campaigns" color={theme.primary} />
      ) : shown.length === 0 ? (
        <EmptyCard icon="megaphone-outline" title={accountItems.length === 0 ? "No campaigns yet" : "No matching campaigns"} message={accountItems.length === 0 ? "Create a campaign, add a creative, and submit it for review." : "Try a different search or status filter."}>
          {accountItems.length === 0 ? <PillButton label="Start your first campaign" onPress={() => router.push("/(app)/ads/campaigns/new" as never)} /> : null}
        </EmptyCard>
      ) : (
        <View style={styles.list}>
          <ThemedText style={TextStyles.caption} themeColor="textSecondary">{shown.length} campaign{shown.length === 1 ? "" : "s"}</ThemedText>
          {shown.map((campaign) => (
            <CampaignCard key={campaign.id} campaign={campaign} onPress={() => router.push(`/(app)/ads/campaigns/${campaign.id}` as never)} onMore={() => setMenuCampaign(campaign)} />
          ))}
        </View>
      )}

      <Sheet visible={filterOpen} title="Filter campaigns" onClose={() => setFilterOpen(false)}>
        <View style={styles.filterBody}>
          <ChipGroup accessibilityLabel="Campaign status" options={[{ value: "ALL", label: "All statuses" }, ...STATUSES.map((value) => ({ value, label: campaignStatusInfo(value).label }))]} selected={[status]} onToggle={(value) => { setStatus(value); setFilterOpen(false); }} />
        </View>
      </Sheet>
      <ActionSheet visible={!!menuCampaign} title={menuCampaign?.name ?? "Campaign"} actions={menuCampaign ? actionsFor(menuCampaign) : []} onClose={() => setMenuCampaign(null)} />
    </AdManagerFrame>
  );
}

const styles = StyleSheet.create({
  pressed: { opacity: 0.65 },
  iconButton: { width: 38, height: 38, borderRadius: 19, alignItems: "center", justifyContent: "center" },
  search: { minHeight: 46, flexDirection: "row", alignItems: "center", gap: Spacing.two, borderWidth: 1, borderRadius: BorderRadius.full, paddingHorizontal: Spacing.three },
  searchInput: { flex: 1, fontSize: 15, paddingVertical: 0 },
  state: { minHeight: 300 },
  loading: { paddingVertical: Spacing.five },
  list: { gap: Spacing.two },
  filterBody: { gap: Spacing.three },
});
