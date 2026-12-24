/**
 * Creatives (Figma "Ads — Creatives"): every creative with its review status,
 * a live preview of the selected one, and "Add creative". Opened from a
 * campaign it shows only that campaign's creatives. Pausing stays a campaign
 * action.
 */

import React, { useCallback, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";

import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { useSession } from "@/core/session/session-provider";
import { MediaImage } from "@/features/feed/components/media-image";
import { useTheme } from "@/hooks/use-theme";
import { ErrorState } from "@/shared/components/error-state";
import { OptionSheet } from "@/shared/components/option-sheet";
import { ScreenBar } from "@/shared/components/settings-row";
import { ActionSheet, type ActionSheetItem } from "@/shared/components/social/action-sheet";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import { CreativeStatusBadge, creativeVisualMediaId } from "../components/ad-manager-cards";
import { EmptyCard } from "../components/ads-ui";
import { SponsoredCard } from "../components/sponsored-card";
import { useAdvertiserApi } from "../hooks/use-advertiser-api";
import { usePreviewSlot } from "../hooks/use-preview-slot";
import type { CampaignView, CreativeView, PickOption } from "../types/advertiser-types";
import { friendlyAdsMessage } from "../utils/ads-errors";
import { campaignActions, canEditCreative, creativeStatusInfo } from "../utils/campaign-status";
import { FORMAT_LABELS } from "../utils/creative-form";
import { appAlert } from "@/shared/components/alert-host";

type Row = { creative: CreativeView; campaign: CampaignView };

function CreativeTile({
  row,
  selected,
  onPress,
  onMore,
}: {
  row: Row;
  selected: boolean;
  onPress: () => void;
  onMore: () => void;
}) {
  const theme = useTheme();
  const { creative, campaign } = row;
  const mediaId = creativeVisualMediaId(creative);
  const video = creative.format === "VIDEO";
  const shape = { width: 56, height: 56, borderRadius: BorderRadius.sm };
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      accessibilityLabel={`${creative.name}, ${creativeStatusInfo(creative.status).label}`}
      style={[styles.tile, { borderColor: selected ? theme.brand : theme.borderDefault }]}
    >
      {mediaId ? (
        <MediaImage mediaId={mediaId} accessibilityLabel={`${creative.name} image`} style={{ ...shape, aspectRatio: 1 }} />
      ) : (
        <View style={[shape, styles.centre, { backgroundColor: video ? theme.categoryEventsSubtle : theme.categorySpareBagSubtle }]}>
          <Ionicons name={video ? "videocam-outline" : "image-outline"} size={22}
            color={video ? theme.categoryEvents : theme.categorySpareBag} />
        </View>
      )}
      <View style={styles.copy}>
        <ThemedText style={TextStyles.name} numberOfLines={1}>{creative.name}</ThemedText>
        <ThemedText style={TextStyles.caption} themeColor="textSecondary" numberOfLines={1}>
          {FORMAT_LABELS[creative.format] ?? creative.format} · {campaign.name}
        </ThemedText>
        <View style={styles.badge}>
          <CreativeStatusBadge status={creative.status} />
        </View>
      </View>
      <Pressable onPress={onMore} accessibilityRole="button" accessibilityLabel={`More actions for ${creative.name}`} hitSlop={10} style={styles.more}>
        <Ionicons name="ellipsis-horizontal" size={20} color={theme.textSecondary} />
      </Pressable>
    </Pressable>
  );
}

export default function CreativeListScreen() {
  const api = useAdvertiserApi();
  const router = useRouter();
  const theme = useTheme();
  const { session } = useSession();
  const { campaignId } = useLocalSearchParams<{ campaignId?: string }>();
  const [campaigns, setCampaigns] = useState<CampaignView[] | null>(null);
  const [accounts, setAccounts] = useState<PickOption[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [menu, setMenu] = useState<Row | null>(null);
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [list, accountList] = await Promise.all([
        api.campaigns(),
        api.advertiserAccounts().catch(() => [] as PickOption[]),
      ]);
      setCampaigns(list.items);
      setAccounts(accountList);
    } catch (e) {
      setError(friendlyAdsMessage(e, "We couldn't load your ads."));
    }
  }, [api]);
  useFocusEffect(useCallback(() => void load(), [load]));

  const scope = (campaigns ?? []).filter((c) => !campaignId || c.id === campaignId);
  const rows: Row[] = scope.flatMap((campaign) =>
    campaign.creatives.filter((cr) => cr.status !== "ARCHIVED").map((creative) => ({ creative, campaign })),
  );
  // Until one is tapped, preview an approved creative if there is one.
  const selected =
    rows.find((r) => r.creative.id === chosen) ?? rows.find((r) => r.creative.status === "APPROVED") ?? rows[0] ?? null;
  const advertiser = selected?.campaign.businessAccountId
    ? (accounts.find((a) => a.id === selected.campaign.businessAccountId)?.label ?? "Business")
    : (session?.profile?.displayName ?? "You");
  const slot = usePreviewSlot(selected?.campaign ?? null, selected?.creative ?? null, advertiser);
  const open = scope.filter((c) => campaignActions(c).addCreative);

  const addTo = (id: string) => router.push(`/(app)/ads/campaigns/${id}/creative` as never);
  const add = () => (open.length === 1 ? addTo(open[0].id) : setPicking(true));

  const archive = (row: Row) => {
    appAlert("Archive creative", `"${row.creative.name}" will stop showing and can't be edited again.`, [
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

  const actions: ActionSheetItem[] = menu ? [
    { key: "view", label: "View details", icon: "eye-outline", onPress: () => router.push(`/(app)/ads/creatives/${menu.creative.id}?campaignId=${menu.campaign.id}` as never) },
    ...(canEditCreative(menu.campaign.status, menu.creative.status)
      ? [
          { key: "edit", label: "Edit creative", icon: "create-outline" as const, onPress: () => router.push(`/(app)/ads/campaigns/${menu.campaign.id}/creative?creativeId=${menu.creative.id}` as never) },
          { key: "archive", label: "Archive creative", icon: "archive-outline" as const, destructive: true, onPress: () => archive(menu) },
        ]
      : []),
  ] : [];

  return (
    <ThemedView style={styles.root}>
      <SafeAreaView style={styles.root} edges={["top", "bottom"]}>
        <ScreenBar title="Creatives" />
        {error ? (
          <View style={styles.root}><ErrorState message={error} onRetry={load} /></View>
        ) : campaigns === null || busy ? (
          <View style={styles.root}><ActivityIndicator style={styles.loading} accessibilityLabel="Loading ads" color={theme.brand} /></View>
        ) : (
          <ScrollView style={styles.root} contentContainerStyle={styles.content}>
            {rows.length === 0 ? (
              <EmptyCard icon="images-outline" title="No ads yet" message="The ads you create for your campaigns will appear here, each with its own approval status." />
            ) : (
              rows.map((row) => (
                <CreativeTile key={row.creative.id} row={row} selected={row.creative.id === selected?.creative.id}
                  onPress={() => setChosen(row.creative.id)} onMore={() => setMenu(row)} />
              ))
            )}
            {selected && slot ? (
              <View style={styles.preview}>
                <View style={styles.previewHead}>
                  <ThemedText style={TextStyles.overline} themeColor="textSecondary">SPONSORED POST · PREVIEW</ThemedText>
                  <CreativeStatusBadge status={selected.creative.status} />
                </View>
                <View style={[styles.frame, { borderColor: theme.borderDefault }]} pointerEvents="none">
                  <SponsoredCard slot={slot} onPress={() => {}}
                    variant={(selected.campaign.placements[0] ?? "").startsWith("FEED_") ? "post" : "card"} style={styles.card} />
                </View>
              </View>
            ) : null}
          </ScrollView>
        )}
        {campaigns !== null && open.length > 0 ? (
          <View style={[styles.bottom, { borderTopColor: theme.divider }]}>
            <Pressable onPress={add} accessibilityRole="button" accessibilityLabel="Add creative"
              style={({ pressed }) => [styles.add, { backgroundColor: theme.surfaceRaised, borderColor: theme.borderDefault }, pressed && styles.pressed]}>
              <Ionicons name="add" size={18} color={theme.text} />
              <ThemedText style={TextStyles.button}>Add creative</ThemedText>
            </Pressable>
          </View>
        ) : null}
      </SafeAreaView>
      <ActionSheet visible={!!menu} onClose={() => setMenu(null)} title={menu?.creative.name} groups={[actions]} />
      <OptionSheet
        visible={picking}
        title="Add a creative to"
        options={open.map((c) => ({ id: c.id, label: c.name }))}
        value={null}
        onSelect={(id) => {
          setPicking(false);
          if (id) addTo(id);
        }}
        onClose={() => setPicking(false)}
      />
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  loading: { paddingVertical: Spacing.five },
  content: { padding: Spacing.three, paddingTop: Spacing.two, gap: Spacing.two },
  tile: { flexDirection: "row", alignItems: "center", gap: 12, borderWidth: 1, borderRadius: BorderRadius.md, padding: 12 },
  centre: { alignItems: "center", justifyContent: "center" },
  copy: { flex: 1, gap: 4 },
  badge: { flexDirection: "row" },
  more: { padding: 4 },
  preview: { gap: Spacing.two, paddingTop: Spacing.one },
  previewHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  frame: { borderWidth: 1, borderRadius: BorderRadius.lg, overflow: "hidden" },
  card: { marginHorizontal: 0, marginVertical: 0, borderWidth: 0, borderBottomWidth: 0 },
  bottom: { borderTopWidth: 1, paddingHorizontal: Spacing.three, paddingTop: 12, paddingBottom: Spacing.two },
  add: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: Spacing.two, minHeight: 52, borderWidth: 1, borderRadius: BorderRadius.full },
  pressed: { opacity: 0.6 },
});
