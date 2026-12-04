/** Creative details with campaign-independent approval status and live-style preview. */

import React, { useCallback, useState } from "react";
import { ActivityIndicator, Image, StyleSheet, View } from "react-native";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { ErrorState } from "@/shared/components/error-state";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import { CreativeStatusBadge } from "../components/ad-manager-cards";
import { AdsShell, InfoRow, PillButton, Section } from "../components/ads-ui";
import { SponsoredCard } from "../components/sponsored-card";
import { useAdvertiserApi } from "../hooks/use-advertiser-api";
import type { AdSlot } from "../types/ads-types";
import type { CampaignView } from "../types/advertiser-types";
import { friendlyAdsMessage } from "../utils/ads-errors";
import { canEditCreative } from "../utils/campaign-status";

export default function CreativeDetailScreen() {
  const api = useAdvertiserApi();
  const router = useRouter();
  const theme = useTheme();
  const params = useLocalSearchParams<{ id: string; campaignId?: string }>();
  const creativeId = typeof params.id === "string" ? params.id : "";
  const campaignId = typeof params.campaignId === "string" ? params.campaignId : "";
  const [campaign, setCampaign] = useState<CampaignView | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setCampaign(await api.campaign(campaignId));
    } catch (e) {
      setError(friendlyAdsMessage(e, "We couldn't load this creative."));
    }
  }, [api, campaignId]);
  useFocusEffect(useCallback(() => void load(), [load]));

  if (error) return <AdsShell title="Creative details"><View style={styles.state}><ErrorState message={error} onRetry={load} /></View></AdsShell>;
  if (!campaign) return <AdsShell title="Creative details"><ActivityIndicator style={styles.loading} accessibilityLabel="Loading creative" color={theme.primary} /></AdsShell>;
  const creative = campaign.creatives.find((item) => item.id === creativeId);
  if (!creative) return <AdsShell title="Creative details"><View style={styles.state}><ErrorState message="This creative is no longer available." onRetry={load} /></View></AdsShell>;

  const primaryImage = creative.assets.find((asset) => asset.role === "PRIMARY_IMAGE" || asset.role === "CAROUSEL_IMAGE" || asset.role === "THUMBNAIL");
  const preview: AdSlot = {
    // Previews are never reported, so they carry no serve token.
    serveToken: "",
    campaignId: campaign.id,
    creativeId: creative.id,
    placementCode: campaign.placements[0] ?? "FEED_NATIVE",
    communityId: "",
    format: creative.format,
    advertiserName: campaign.businessAccountId ? "Business" : "You",
    headline: creative.headline ?? creative.name,
    primaryText: creative.primaryText ?? null,
    description: creative.description ?? null,
    callToActionCode: creative.callToActionCode ?? null,
    callToActionLabel: creative.callToActionCode ?? null,
    callToActionUrl: creative.callToActionUrl ?? null,
    sourceType: creative.sourceType ?? null,
    sourceId: creative.sourceId ?? null,
    assets: creative.assets.map((asset) => ({ ...asset, url: asset.url ?? null })),
    attributes: {},
    engagementPostId: creative.sourceType === "FEED_POST" ? creative.sourceId : null,
  };

  return (
    <AdsShell title="Creative details" subtitle={creative.name}>
      <View style={styles.head}>
        <View style={styles.flex}>
          <ThemedText style={TextStyles.title}>{creative.name}</ThemedText>
          <ThemedText style={TextStyles.caption} themeColor="textSecondary">{campaign.name}</ThemedText>
        </View>
        <CreativeStatusBadge status={creative.status} />
      </View>
      {creative.rejectionReason ? <View style={[styles.rejection, { backgroundColor: theme.errorSurface }]}><ThemedText style={[TextStyles.caption, { color: theme.error }]}>{creative.rejectionReason}</ThemedText></View> : null}
      {primaryImage?.url ? <Image source={{ uri: primaryImage.url }} style={styles.image} resizeMode="cover" accessibilityLabel={`${creative.name} preview image`} /> : null}
      <SponsoredCard slot={preview} onPress={() => {}} variant={(campaign.placements[0] ?? "").startsWith("FEED_") ? "post" : "card"} style={styles.preview} />
      <Section title="Creative setup" icon="information-circle-outline">
        <InfoRow label="Type" value={creative.creativeType === "PROMOTED_CONTENT" ? "Promoted content" : "Dedicated creative"} />
        <InfoRow label="Format" value={creative.format.replace(/_/g, " ").toLowerCase()} />
        <InfoRow label="Language" value={creative.languageCode ?? "Not specified"} />
        {creative.headline ? <InfoRow label="Headline" value={creative.headline} /> : null}
        {creative.primaryText ? <InfoRow label="Primary text" value={creative.primaryText} /> : null}
        {creative.description ? <InfoRow label="Description" value={creative.description} /> : null}
        {creative.callToActionUrl ? <InfoRow label="Link" value={creative.callToActionUrl} /> : null}
        {creative.sourceType && creative.sourceId ? <InfoRow label="Promoted source" value={`${creative.sourceType.replace(/_/g, " ").toLowerCase()} · ${creative.sourceId}`} /> : null}
      </Section>
      {canEditCreative(campaign.status, creative.status) ? (
        <PillButton label="Edit creative" onPress={() => router.push(`/(app)/ads/campaigns/${campaign.id}/creative?creativeId=${creative.id}` as never)} />
      ) : null}
    </AdsShell>
  );
}

const styles = StyleSheet.create({
  state: { minHeight: 300 },
  loading: { paddingVertical: Spacing.five },
  flex: { flex: 1 },
  head: { flexDirection: "row", alignItems: "flex-start", gap: Spacing.two },
  rejection: { borderRadius: BorderRadius.md, padding: Spacing.three - 4 },
  image: { width: "100%", height: 180, borderRadius: BorderRadius.lg },
  preview: { marginHorizontal: 0 },
});
