/**
 * A creative as the feed would draw it, for the advertiser's own preview. Saved
 * assets only carry a media id, so their signed URLs are resolved here. A
 * preview has no serve token, so nothing it shows is ever counted.
 */
import { useEffect, useState } from "react";

import { useSession } from "@/core/session/session-provider";
import { getMediaUrl } from "@/features/feed/utils/media-cache";
import type { CampaignView, CreativeView } from "../types/advertiser-types";
import type { AdSlot } from "../types/ads-types";

export function usePreviewSlot(
  campaign: CampaignView | null,
  creative: CreativeView | null,
  advertiserName: string,
): AdSlot | null {
  const { apiClient } = useSession();
  const [urls, setUrls] = useState<Record<string, string>>({});
  const missing = (creative?.assets ?? [])
    .filter((a) => !a.url && a.role !== "PRIMARY_VIDEO" && !urls[a.mediaId])
    .map((a) => a.mediaId)
    .join(",");

  useEffect(() => {
    if (!missing) return;
    let live = true;
    for (const mediaId of missing.split(",")) {
      getMediaUrl(apiClient, mediaId)
        .then((url) => live && setUrls((u) => ({ ...u, [mediaId]: url })))
        .catch(() => {});
    }
    return () => {
      live = false;
    };
  }, [apiClient, missing]);

  if (!campaign || !creative) return null;
  return {
    serveToken: "",
    campaignId: campaign.id,
    creativeId: creative.id,
    placementCode: campaign.placements[0] ?? "FEED_NATIVE",
    communityId: "",
    format: creative.format,
    advertiserName,
    headline: creative.headline ?? creative.name,
    primaryText: creative.primaryText ?? null,
    description: creative.description ?? null,
    callToActionCode: creative.callToActionCode ?? null,
    callToActionLabel: creative.callToActionCode ?? null,
    callToActionUrl: creative.callToActionUrl ?? null,
    sourceType: creative.sourceType ?? null,
    sourceId: creative.sourceId ?? null,
    assets: creative.assets.map((a) => ({ ...a, url: a.url ?? urls[a.mediaId] ?? null })),
    attributes: {},
    engagementPostId: creative.sourceType === "FEED_POST" ? creative.sourceId : null,
  };
}
