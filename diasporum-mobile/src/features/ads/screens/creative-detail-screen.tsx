/** Creative details with campaign-independent approval status and live-style preview. */

import React, { useCallback, useState } from "react";
import { Image } from "expo-image";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";

import { ThemedText } from "@/components/themed-text";
import { useSession } from "@/core/session/session-provider";
import { useTheme } from "@/hooks/use-theme";
import { ErrorState } from "@/shared/components/error-state";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import { CreativeStatusBadge } from "../components/ad-manager-cards";
import { AdsShell, InfoRow, PillButton, Section } from "../components/ads-ui";
import { SponsoredCard } from "../components/sponsored-card";
import { useAdvertiserApi } from "../hooks/use-advertiser-api";
import { usePreviewSlot } from "../hooks/use-preview-slot";
import type { CampaignView } from "../types/advertiser-types";
import { friendlyAdsMessage } from "../utils/ads-errors";
import { canEditCreative } from "../utils/campaign-status";

export default function CreativeDetailScreen() {
  const api = useAdvertiserApi();
  const router = useRouter();
  const theme = useTheme();
  const { session } = useSession();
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

  const creative = campaign?.creatives.find((item) => item.id === creativeId) ?? null;
  const preview = usePreviewSlot(campaign, creative, campaign?.businessAccountId ? "Business" : (session?.profile?.displayName ?? "You"));

  if (error) return <AdsShell title="Creative details"><View style={styles.state}><ErrorState message={error} onRetry={load} /></View></AdsShell>;
  if (!campaign) return <AdsShell title="Creative details"><ActivityIndicator style={styles.loading} accessibilityLabel="Loading creative" color={theme.brand} /></AdsShell>;
  if (!creative || !preview) return <AdsShell title="Creative details"><View style={styles.state}><ErrorState message="This creative is no longer available." onRetry={load} /></View></AdsShell>;

  const primaryImage = preview.assets.find((asset) => asset.role === "PRIMARY_IMAGE" || asset.role === "CAROUSEL_IMAGE" || asset.role === "THUMBNAIL");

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
      {primaryImage?.url ? <Image transition={150} source={{ uri: primaryImage.url }} style={styles.image} contentFit="cover" accessibilityLabel={`${creative.name} preview image`} /> : null}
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
