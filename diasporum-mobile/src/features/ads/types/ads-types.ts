/**
 * Ads delivery wire types — mirror backend `AdsApi` records
 * (AdSlot, AdAsset, DeliveryRef, DeliveryResult). Bare JSON, camelCase.
 */

/** Placement codes seeded in `ad_placement_types` (V32). */
export type AdPlacementCode =
  | "FEED_NATIVE"
  | "FEED_BANNER"
  | "MARKETPLACE_NATIVE"
  | "EVENTS_NATIVE"
  | "JOBS_NATIVE"
  | "PROPERTY_NATIVE"
  | "VEHICLE_NATIVE"
  | "SPARE_BAG_NATIVE"
  | "SERVICE_NATIVE";

export type AdFormat =
  | "NATIVE_CARD"
  | "BANNER"
  | "INTERSTITIAL"
  | "CAROUSEL"
  | "VIDEO";

/** Promotable sources the backend accepts today. */
export type AdSourceType =
  | "FEED_POST"
  | "PROPERTY_LISTING"
  | "VEHICLE_LISTING"
  | "JOB_LISTING"
  | "BUSINESS_PROFILE"
  | "SHOP_PRODUCT"
  | "SERVICE_LISTING"
  | "EVENT"
  | "SPARE_BAG_TRAVELLER_JOURNEY"
  | "SPARE_BAG_SENDER_REQUEST";

export interface AdAsset {
  mediaId: string;
  role: string;
  displayOrder: number;
  /** Signed download URL; null when storage is disabled or the asset is gone. */
  url: string | null;
}

export interface AdSlot {
  /**
   * Single-use token issued by the server for this exact serve. Impressions
   * and clicks are only counted when they present it.
   */
  serveToken: string;
  campaignId: string;
  creativeId: string;
  placementCode: string;
  communityId: string;
  format: AdFormat | string;
  advertiserName: string | null;
  headline: string | null;
  primaryText: string | null;
  description: string | null;
  callToActionCode: string | null;
  callToActionLabel: string | null;
  callToActionUrl: string | null;
  sourceType: AdSourceType | string | null;
  sourceId: string | null;
  assets: AdAsset[];
  attributes: Record<string, unknown> | null;
  /**
   * Post id the like/comment/share/save row attaches to: the dedicated
   * creative's hidden backing post, or the boosted feed post. Null when the
   * creative has no post behind it — render no engagement controls then.
   */
  engagementPostId: string | null;
}

export interface AdServeResponse {
  items: AdSlot[];
}

export interface DeliveryRef {
  serveToken: string;
  campaignId: string;
  creativeId: string;
  placementCode: string;
  communityId: string;
}

export interface DeliveryResult {
  counted: boolean;
}

export interface AdPreferences {
  interestTargeting: boolean;
}
