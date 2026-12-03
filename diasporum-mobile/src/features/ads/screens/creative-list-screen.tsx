/** Account-wide creatives list. Pause/resume intentionally remains campaign-level. */

import React, { useCallback, useMemo, useState } from "react";
import { ActivityIndicator, Alert, StyleSheet, View } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";

import { useTheme } from "@/hooks/use-theme";
import { ErrorState } from "@/shared/components/error-state";
import { Spacing } from "@/shared/theme/spacing";
import { AdManagerFrame } from "../components/ad-manager-navigation";
import { CreativeCard } from "../components/ad-manager-cards";
import { ActionSheet, type ActionSheetItem } from "../components/action-sheet";
import { EmptyCard } from "../components/ads-ui";
import { useAdvertiserApi } from "../hooks/use-advertiser-api";
import type { CampaignView, CreativeView } from "../types/advertiser-types";
import { friendlyAdsMessage } from "../utils/ads-errors";
import { canEditCreative } from "../utils/campaign-status";

type Row = { creative: CreativeView; campaign: CampaignView };

export default function CreativeListScreen() {
  const api = useAdvertiserApi();
  const router = useRouter();
  const theme = useTheme();
  const [campaigns, setCampaigns] = useState<CampaignView[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Row | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      setCampaigns((await api.campaigns()).items);
    } catch (e) {
      setError(friendlyAdsMessage(e, "We couldn't load your ads."));
    }
  }, [api]);
  useFocusEffect(useCallback(() => void load(), [load]));

  const rows = useMemo(() => {
    const result: Row[] = [];
    for (const campaign of campaigns ?? []) {
      for (const creative of campaign.creatives) if (creative.status !== "ARCHIVED") result.push({ creative, campaign });
    }
    return result;
  }, [campaigns]);

  const archive = (row: Row) => {
    Alert.alert("Archive creative", `"${row.creative.name}" will stop showing and can't be edited again.`, [
      { text: "Keep", style: "cancel" },
      {
        text: "Archive",
        style: "destructive",
        onPress: () => {
          setBusy(true);
          void api.archiveCreative(row.creative.id)
            .then(load)
            .catch((e) => setError(friendlyAdsMessage(e, "We couldn't archive that creative.")))
            .finally(() => setBusy(false));
        },
      },
    ]);
  };

  const actions: ActionSheetItem[] = selected ? [
    { key: "view", label: "View details", icon: "eye-outline", onPress: () => router.push(`/(app)/ads/creatives/${selected.creative.id}?campaignId=${selected.campaign.id}` as never) },
    ...(canEditCreative(selected.campaign.status, selected.creative.status) ? [{ key: "edit", label: "Edit creative", icon: "create-outline" as const, onPress: () => router.push(`/(app)/ads/campaigns/${selected.campaign.id}/creative?creativeId=${selected.creative.id}` as never) }] : []),
    ...(canEditCreative(selected.campaign.status, selected.creative.status) ? [{ key: "archive", label: "Archive creative", icon: "archive-outline" as const, destructive: true, onPress: () => archive(selected) }] : []),
  ] : [];

  return (
    <AdManagerFrame active="campaigns" title="Ads" subtitle="Creatives across your campaigns">
      {error ? (
        <View style={styles.state}><ErrorState message={error} onRetry={load} /></View>
      ) : campaigns === null || busy ? (
        <ActivityIndicator style={styles.loading} accessibilityLabel="Loading ads" color={theme.primary} />
      ) : rows.length === 0 ? (
        <EmptyCard icon="images-outline" title="No ads yet" message="The ads you create for your campaigns will appear here, each with its own approval status." />
      ) : (
        <View style={styles.list}>
          {rows.map((row) => (
            <CreativeCard
              key={row.creative.id}
              creative={row.creative}
              campaignName={row.campaign.name}
              onPress={() => router.push(`/(app)/ads/creatives/${row.creative.id}?campaignId=${row.campaign.id}` as never)}
              onMore={() => setSelected(row)}
            />
          ))}
        </View>
      )}
      <ActionSheet visible={!!selected} title={selected?.creative.name ?? "Creative"} actions={actions} onClose={() => setSelected(null)} />
    </AdManagerFrame>
  );
}

const styles = StyleSheet.create({
  state: { minHeight: 300 },
  loading: { paddingVertical: Spacing.five },
  list: { gap: Spacing.two },
});
