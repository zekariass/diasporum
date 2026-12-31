/**
 * Advertiser wire types — mirror backend `AdModels` records exposed by
 * AdvertiserAdsController (`/api/v1/ads`). Money is integer minor units of the
 * campaign currency; instants are ISO-8601 strings.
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

export type CampaignObjective =
  | "AWARENESS"
  | "TRAFFIC"
  | "ENGAGEMENT"
  | "LEADS"
  | "CONVERSIONS";

export type PricingModel = "FIXED_FEE" | "PREPAID_BUDGET";
export type ChargeModel = "FLAT" | "CPM" | "CPC";

export type TargetDimension =
  | "COMMUNITY"
  | "ORIGIN_COUNTRY"
  | "DESTINATION_COUNTRY"
  | "INTEREST";
export type TargetMode = "INCLUDE" | "EXCLUDE";

export type CreativeType = "DEDICATED" | "PROMOTED_CONTENT";
export type CreativeStatus =
  | "DRAFT"
  | "PENDING_REVIEW"
  | "APPROVED"
  | "REJECTED"
  | "ARCHIVED";
export type AssetRole =
  | "PRIMARY_IMAGE"
  | "PRIMARY_VIDEO"
  | "THUMBNAIL"
  | "CAROUSEL_IMAGE"
  | "LOGO";

export interface TargetInput {
  dimension: TargetDimension;
  mode: TargetMode;
  /** Community, country or interest id, per dimension. */
  id: string;
}

/**
 * Campaign save payload. Pricing is platform-owned (docs/ads/rate-card-pricing.md):
 * the server resolves the unit rate, currency and fixed fee from the advertiser's
 * rate card, so the client never sends them — only the budget is the advertiser's.
 */
export interface CampaignInput {
  businessAccountId: string | null;
  name: string;
  description: string | null;
  campaignKind: "STANDARD" | "MARKETPLACE_AD";
  objective: CampaignObjective;
  pricingModel: PricingModel;
  chargeModel: ChargeModel;
  budgetLimitMinor: number | null;
  dailyBudgetLimitMinor: number | null;
  startsAt: string;
  endsAt: string;
  timezone: string;
  frequencyCapCount: number | null;
  frequencyCapWindowHours: number | null;
  placements: string[];
  targets: TargetInput[];
}

/** One charge model in the advertiser's pricing offer (`GET /ads/pricing`). */
export interface PricingRateView {
  chargeModel: ChargeModel;
  rateMinor: number;
  currencyCode: string;
}

/**
 * What the advertiser's market charges, resolved server-side for their country of
 * residence. Models without a rate are absent — the editor hides those options.
 */
export interface PricingOfferView {
  countryId: string;
  countryName: string | null;
  rates: PricingRateView[];
}

export interface TargetView {
  id: string;
  dimension: TargetDimension;
  mode: TargetMode;
  communityId: string | null;
  countryId: string | null;
  interestId: string | null;
}

export interface AssetInput {
  mediaId: string;
  role: AssetRole;
}

export interface AssetView {
  mediaId: string;
  role: AssetRole;
  displayOrder: number;
  /** Short-lived signed download URL supplied by the backend when available. */
  url?: string | null;
}

export interface SourceInput {
  type: string;
  id: string;
}

export interface CreativeInput {
  name: string;
  creativeType: CreativeType;
  format: string;
  headline: string | null;
  primaryText: string | null;
  description: string | null;
  callToActionCode: string | null;
  callToActionUrl: string | null;
  languageCode: string | null;
  attributes: Record<string, unknown>;
  assets: AssetInput[];
  source: SourceInput | null;
}

export interface CreativeView {
  id: string;
  campaignId: string;
  name: string;
  creativeType: CreativeType;
  format: string;
  headline: string | null;
  primaryText: string | null;
  description: string | null;
  callToActionCode: string | null;
  callToActionUrl: string | null;
  languageCode: string | null;
  attributes: Record<string, unknown> | null;
  status: CreativeStatus;
  rejectionReason: string | null;
  assets: AssetView[];
  sourceType: string | null;
  sourceId: string | null;
}

export type BoostAudienceKey = "COMMUNITY" | "ORIGIN" | "COUNTRY";

export interface BoostAudience {
  key: BoostAudienceKey;
  name: string;
  communities: number;
  members: number;
}

/** GET /ads/boosts/options: what a boost of this post can reach and how it can be paid for. */
export interface BoostOptions {
  postId: string;
  communityName: string;
  audiences: BoostAudience[];
  /** Price of a thousand views; null when the viewer's market has no price. */
  rateMinor: number | null;
  currencyCode: string | null;
  paidAvailable: boolean;
  /** `limit`/`remaining` null means no limit. */
  free: { included: boolean; remaining: number | null; limit: number | null; views: number; days: number };
  runningCampaignId: string | null;
  /** STORE: buy one of `packs` in the app store. LOCAL: choose a budget. */
  payWith: PayWith | null;
  packs: BoostPack[];
}

export type PayWith = "STORE" | "LOCAL";

/** Views and days sold as one app-store product, which carries the price. */
export interface BoostPack {
  id: string;
  views: number;
  days: number;
  storeProductId: string;
}

export interface BoostInput {
  postId: string;
  audience: BoostAudienceKey;
  free: boolean;
  budgetMinor?: number;
  days?: number;
  packId?: string;
}

export interface CampaignView {
  id: string;
  individualUserId: string | null;
  businessAccountId: string | null;
  name: string;
  description: string | null;
  campaignKind: string;
  objective: CampaignObjective;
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
  /** The plan benefit paying for this campaign, if one does. */
  benefitFeatureKey?: string | null;
}

export interface MetricRow {
  date: string;
  creativeId: string | null;
  placementCode: string | null;
  communityId: string | null;
  impressions: number;
  clicks: number;
  invalidClicks: number;
  costMinor: number;
  /**
   * Click-through conversions attributed to this row on the day they happened (backend
   * `AdConversionService`). Never identifies who converted. Optional for older backends.
   */
  conversions?: number;
}

export interface PlacementView {
  code: string;
  name: string;
  surface: string;
  format: string;
}

export interface CallToActionView {
  code: string;
  label: string;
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

export interface Items<T> {
  items: T[];
}

/** A labelled reference option for pickers (community, country, interest, listing). */
export interface PickOption {
  id: string;
  label: string;
  detail?: string | null;
}

// ---- self-serve funding ("Add funds") ----

/** Machine reasons the backend gives when a campaign cannot be funded in the app. */
export type FundingReason =
  | "AD_CAMPAIGN_NOT_FUNDABLE"
  | "AD_SCHEDULE_ENDED"
  | "AD_CAMPAIGN_FULLY_FUNDED"
  | "AD_CURRENCY_NOT_PAYABLE"
  | "AD_NO_PAYMENT_METHOD";

export interface FundingMethodView {
  providerKey: string;
  displayName: string;
  methods: string[];
  requiresManualVerification: boolean;
}

/** GET /api/v1/ads/campaigns/{id}/funding. */
export interface FundingView {
  campaignId: string;
  status: CampaignStatus;
  chargeModel: string;
  currencyCode: string;
  fundedMinor: number;
  amountDueMinor: number;
  minAmountMinor: number;
  maxAmountMinor: number;
  fundable: boolean;
  reason: FundingReason | string | null;
  methods: FundingMethodView[];
  payWith: PayWith | null;
  packs: BoostPack[];
}

export interface DepositRequest {
  amountMinor?: number;
  /** Instead of an amount: what is bought in the app store. */
  packId?: string;
  providerKey: string;
  method?: string;
  payerPhone?: string | null;
  idempotencyKey: string;
}

/** POST /api/v1/ads/campaigns/{id}/deposits: what the app must do next. */
export interface DepositCheckoutView {
  depositId: string;
  paymentId: string;
  campaignId: string;
  amountMinor: number;
  currencyCode: string;
  providerKey: string;
  /** REQUIRES_ACTION (open details.paymentUrl), PENDING (transfer + proof) or SUCCEEDED. */
  status: string;
  instructions: string | null;
  details: Record<string, unknown> | null;
}

export type DepositStatus =
  | "PAID"
  | "AWAITING_PAYMENT"
  | "AWAITING_VERIFICATION"
  | "PROOF_REJECTED"
  | "FAILED"
  | "REFUNDED";

/** GET /api/v1/ads/deposits. */
export interface DepositView {
  depositId: string;
  paymentId: string;
  campaignId: string;
  campaignName: string;
  amountMinor: number;
  currencyCode: string;
  providerKey: string;
  requiresManualVerification: boolean;
  status: DepositStatus | string;
  rejectionReason: string | null;
  createdAt: string;
  paidAt: string | null;
}

/** POST /api/v1/me/billing/payments/{id}/confirm. */
export interface DepositPaymentState {
  paymentId: string;
  status: "PENDING" | "SUCCEEDED" | "FAILED" | "CANCELED" | string;
}

