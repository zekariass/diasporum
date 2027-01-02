/**
 * Ads admin DTOs — mirror `ads.internal.domain.AdModels` (backend).
 * Money in the ads module is integer MINOR units of the campaign currency
 * (`*Minor` fields), not BigDecimal; format with `formatMinor` in ./format.ts.
 */

export type CampaignStatus =
  | "DRAFT"
  | "PENDING_REVIEW"
  | "REJECTED"
  | "PENDING_PAYMENT"
  | "ACTIVE"
  | "PAUSED"
  | "BUDGET_EXHAUSTED"
  | "COMPLETED"
  | "CANCELLED";

export type PricingModel = "PREPAID_BUDGET" | "FIXED_FEE";
export type ChargeModel = "CPM" | "CPC" | "FLAT";
export type TargetDimension = "COMMUNITY" | "ORIGIN_COUNTRY" | "DESTINATION_COUNTRY" | "INTEREST";
export type TargetMode = "INCLUDE" | "EXCLUDE";

export interface TargetView {
  id: string;
  dimension: TargetDimension;
  mode: TargetMode;
  communityId: string | null;
  countryId: string | null;
  interestId: string | null;
}

export interface AssetView {
  mediaId: string;
  /** PRIMARY_IMAGE | PRIMARY_VIDEO | THUMBNAIL | CAROUSEL_IMAGE | LOGO */
  role: string;
  displayOrder: number;
  /** Short-lived signed download URL; null when the asset cannot be served. */
  url: string | null;
}

export interface CreativeView {
  id: string;
  campaignId: string;
  name: string | null;
  /** DEDICATED | PROMOTED_CONTENT */
  creativeType: string;
  /** NATIVE_CARD | BANNER | INTERSTITIAL | CAROUSEL | VIDEO */
  format: string;
  headline: string | null;
  primaryText: string | null;
  description: string | null;
  callToActionCode: string | null;
  callToActionUrl: string | null;
  languageCode: string | null;
  attributes: Record<string, unknown> | null;
  /** DRAFT | PENDING_REVIEW | APPROVED | REJECTED | ARCHIVED */
  status: string;
  rejectionReason: string | null;
  assets: AssetView[];
  sourceType: string | null;
  sourceId: string | null;
}

export interface CampaignView {
  id: string;
  individualUserId: string | null;
  businessAccountId: string | null;
  name: string;
  description: string | null;
  /** STANDARD | MARKETPLACE_AD */
  campaignKind: string;
  /** AWARENESS | TRAFFIC | ENGAGEMENT | LEADS | CONVERSIONS */
  objective: string;
  pricingModel: PricingModel;
  chargeModel: ChargeModel;
  bidAmountMinor: number | null;
  currencyCode: string;
  fixedFeeAmountMinor: number | null;
  budgetLimitMinor: number | null;
  dailyBudgetLimitMinor: number | null;
  startsAt: string;
  endsAt: string;
  timezone: string;
  frequencyCapCount: number | null;
  frequencyCapWindowHours: number | null;
  status: CampaignStatus;
  rejectionReason: string | null;
  totalImpressions: number;
  totalClicks: number;
  totalSpendMinor: number;
  fundedMinor: number;
  availableMinor: number;
  createdAt: string;
  updatedAt: string;
  placements: string[];
  targets: TargetView[];
  creatives: CreativeView[];
  /** What a plan paid for, e.g. POST_BOOST_FREE; null for an ordinary campaign. */
  benefitFeatureKey: string | null;
}

export interface LedgerEntryView {
  id: string;
  entryType: string;
  amountMinor: number;
  currencyCode: string;
  reference: string | null;
  reason: string | null;
  createdAt: string;
}

/** Views members buy through the App Store or Google Play, which hold the price (`AdModels.BoostPackView`). */
export interface BoostPackView {
  id: string;
  views: number;
  days: number;
  storeProductId: string;
  active: boolean;
}

/** One row of the platform rate card (`AdModels.RateCardView`). Null {@code countryId} = global default. */
export interface RateCardView {
  id: string;
  countryId: string | null;
  countryName: string | null;
  chargeModel: ChargeModel;
  rateMinor: number;
  currencyCode: string;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

/** Backend rule (AdReviewService.reason): trimmed length 10–2000. */
export const REJECTION_REASON_MIN = 10;
export const REJECTION_REASON_MAX = 2000;

/** `GET/PUT /admin/ads/network-fill` — whether empty feed ad slots may show Google ads. */
export interface NetworkFillSetting {
  enabled: boolean;
  /** Null until the switch has been set once. */
  updatedAt: string | null;
}
