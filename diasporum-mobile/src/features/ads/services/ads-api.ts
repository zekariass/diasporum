/**
 * Ads delivery API — wraps AdDeliveryController.
 * Eligibility (targeting, budget, frequency caps, blocks) is decided by the
 * backend; the client only renders what it is given and reports back.
 */

import type { ApiClient } from "@/core/api/api-client";
import type {
  AdPreferences,
  AdServeResponse,
  AdSlot,
  DeliveryRef,
  DeliveryResult,
} from "../types/ads-types";

const AUTH = { authenticated: true } as const;

/** The reference the backend re-checks when counting an impression or click. */
export function deliveryRef(slot: AdSlot): DeliveryRef {
  return {
    serveToken: slot.serveToken,
    campaignId: slot.campaignId,
    creativeId: slot.creativeId,
    placementCode: slot.placementCode,
    communityId: slot.communityId,
  };
}

export function createAdsApi(client: ApiClient) {
  return {
    /** GET /ads/serve — limit is clamped to 1..5 by the backend. */
    serve: (placement: string, communityId?: string | null, limit = 1) => {
      const params = new URLSearchParams({ placement, limit: String(limit) });
      if (communityId) params.set("communityId", communityId);
      return client.get<AdServeResponse>(
        `/api/v1/ads/serve?${params.toString()}`,
        AUTH,
      );
    },

    recordImpression: (slot: AdSlot) =>
      client.post<DeliveryResult>(
        "/api/v1/ads/impressions",
        deliveryRef(slot),
        AUTH,
      ),

    recordClick: (slot: AdSlot) =>
      client.post<DeliveryResult>("/api/v1/ads/clicks", deliveryRef(slot), AUTH),

    preferences: () =>
      client.get<AdPreferences>("/api/v1/me/ad-preferences", AUTH),

    setPreferences: (prefs: AdPreferences) =>
      client.put<AdPreferences>("/api/v1/me/ad-preferences", prefs, AUTH),
  };
}

export type AdsApi = ReturnType<typeof createAdsApi>;
