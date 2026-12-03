/**
 * CreativeEditorScreen — standalone route for adding or editing one creative.
 * The reusable CreativeEditorForm is shared with the campaign creation wizard.
 */

import React, { useCallback, useState } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";

import { useTheme } from "@/hooks/use-theme";
import { ErrorState } from "@/shared/components/error-state";
import { Spacing } from "@/shared/theme/spacing";
import { AdsShell } from "../components/ads-ui";
import { CreativeEditorForm } from "../components/creative-editor-form";
import { useAdvertiserApi } from "../hooks/use-advertiser-api";
import type { CampaignView } from "../types/advertiser-types";
import { friendlyAdsMessage } from "../utils/ads-errors";

export default function CreativeEditorScreen() {
  const api = useAdvertiserApi();
  const router = useRouter();
  const theme = useTheme();
  const params = useLocalSearchParams<{ id: string; creativeId?: string }>();
  const campaignId = typeof params.id === "string" ? params.id : "";
  const creativeId = typeof params.creativeId === "string" ? params.creativeId : null;

  const [campaign, setCampaign] = useState<CampaignView | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      setCampaign(await api.campaign(campaignId));
    } catch (e) {
      setLoadError(friendlyAdsMessage(e, "We couldn't load this creative."));
    }
  }, [api, campaignId]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const title = creativeId ? "Edit creative" : "New creative";
  const back = `/(app)/ads/campaigns/${campaignId}`;
  if (loadError) {
    return (
      <AdsShell title={title} backFallback={back}>
        <View style={styles.state}>
          <ErrorState message={loadError} onRetry={load} />
        </View>
      </AdsShell>
    );
  }
  if (!campaign) {
    return (
      <AdsShell title={title} backFallback={back}>
        <ActivityIndicator style={styles.loading} accessibilityLabel="Loading" color={theme.primary} />
      </AdsShell>
    );
  }

  const creative = creativeId ? campaign.creatives.find((item) => item.id === creativeId) : null;
  if (creativeId && !creative) {
    return (
      <AdsShell title={title} backFallback={back}>
        <View style={styles.state}>
          <ErrorState message="This creative is no longer available." onRetry={load} />
        </View>
      </AdsShell>
    );
  }

  return (
    <AdsShell title={title} subtitle={campaign.name} backFallback={back}>
      <CreativeEditorForm
        campaign={campaign}
        creative={creative}
        onSaved={() => {
          if (router.canGoBack()) router.back();
          else router.replace(`/(app)/ads/campaigns/${campaignId}` as never);
        }}
      />
    </AdsShell>
  );
}

const styles = StyleSheet.create({
  state: { minHeight: 320 },
  loading: { paddingVertical: Spacing.five },
});
