/**
 * Friendly copy for ads error codes (AdCampaignService / AdAccess / BillingApi
 * consume / media upload). Keys off `ApiError.backendCode`; never shows raw codes.
 */

import { ApiError } from "@/core/api/api-error";

const MESSAGES: Record<string, string> = {
  AD_CAMPAIGN_NOT_FOUND: "This campaign no longer exists.",
  AD_CREATIVE_NOT_FOUND: "This creative no longer exists.",
  AD_CAMPAIGN_NOT_EDITABLE:
    "This campaign can't be changed right now. Withdraw it from review first, or it has already ended.",
  AD_CREATIVE_NOT_EDITABLE: "This creative can't be changed any more.",
  AD_CAMPAIGN_NOT_DELETABLE:
    "Only unfunded drafts can be deleted. Cancel the campaign instead.",
  AD_CAMPAIGN_INVALID_TRANSITION:
    "That action isn't available for this campaign's current status. Refresh and try again.",
  AD_ADVERTISER_IMMUTABLE: "You can't change who is advertising after the campaign is created.",
  BUSINESS_ROLE_REQUIRED: "You need a manager role on that business account to advertise for it.",
  AD_CAMPAIGN_NAME_INVALID: "Give your campaign a name under 200 characters.",
  AD_CAMPAIGN_DESCRIPTION_INVALID: "The description is too long.",
  AD_OBJECTIVE_INVALID: "Choose a campaign objective.",
  AD_PRICING_INVALID: "Choose how you want to pay for this campaign.",
  AD_BUDGET_REQUIRED: "Enter a total budget.",
  AD_DAILY_BUDGET_INVALID: "The daily limit must be positive and no more than the total budget.",
  AD_RATE_UNAVAILABLE: "Advertising pricing isn't available for that option in your market yet.",
  AD_PRICING_COUNTRY_REQUIRED:
    "Set your country of residence on your profile before advertising.",
  AD_SCHEDULE_INVALID: "The end date must be after the start date.",
  AD_SCHEDULE_ENDED: "The schedule has already ended. Choose a later end date.",
  AD_TIMEZONE_INVALID: "Your device timezone isn't recognised. Please try again.",
  AD_FREQUENCY_CAP_INVALID: "Set both frequency fields (up to 168 hours) or leave both blank.",
  AD_PLACEMENT_INVALID: "One of the placements isn't available any more.",
  AD_PLACEMENT_REQUIRED: "Choose at least one placement before submitting.",
  AD_TARGETING_REQUIRED:
    "Include at least one community, origin country or destination country before submitting.",
  AD_TARGETS_TOO_MANY: "You have too many targeting rules (maximum 200).",
  AD_TARGET_INVALID: "One of the targeting rules is invalid.",
  AD_TARGET_NOT_FOUND: "One of the selected communities, countries or interests isn't available.",
  AD_TARGET_CONFLICT: "The same audience can't be both included and excluded.",
  AD_CREATIVE_REQUIRED: "Add at least one creative before submitting.",
  AD_CREATIVE_FORMAT_NOT_PLACEABLE:
    "A creative's format doesn't match any of the campaign's placements.",
  AD_CREATIVE_NAME_INVALID: "Give the creative a name under 200 characters.",
  AD_CREATIVE_TYPE_INVALID: "Choose what kind of ad this is.",
  AD_CREATIVE_FORMAT_INVALID: "Choose an ad format.",
  AD_HEADLINE_INVALID: "Add a headline under 300 characters.",
  AD_PRIMARY_TEXT_INVALID: "The ad text is too long.",
  AD_DESCRIPTION_INVALID: "The description is too long.",
  AD_CALL_TO_ACTION_INVALID: "That button label isn't available.",
  AD_CALL_TO_ACTION_URL_INVALID: "Enter a full https:// link.",
  AD_CALL_TO_ACTION_URL_REQUIRED: "Add the link the button opens.",
  AD_LANGUAGE_INVALID: "That language isn't supported.",
  AD_ATTRIBUTES_TOO_LARGE: "This creative has too much extra data.",
  AD_ASSETS_TOO_MANY: "Use at most 10 images or videos.",
  AD_ASSET_INVALID: "One of the files is duplicated or missing.",
  AD_ASSET_ROLE_INVALID: "One of the files has an invalid role.",
  AD_ASSET_NOT_USABLE: "One of the files isn't ready yet. Wait a moment or upload it again.",
  AD_VIDEO_ASSET_REQUIRED: "Video ads need a video.",
  AD_CAROUSEL_ASSETS_REQUIRED: "Carousel ads need at least two images.",
  AD_IMAGE_ASSET_REQUIRED: "This format needs a main image.",
  AD_SOURCE_REQUIRED: "Choose the listing to promote.",
  AD_SOURCE_TYPE_NOT_SUPPORTED: "That kind of listing can't be promoted yet.",
  AD_SOURCE_NOT_OWNED: "You can only promote your own listings.",
  AD_SOURCE_NOT_ALLOWED: "Only promoted-listing ads can link to a listing.",
  AD_SOURCE_NOT_PROMOTABLE:
    "The promoted listing must be published and visible country-wide before you submit.",
  AD_METRICS_RANGE_INVALID: "That date range isn't valid.",
  AD_BOOST_ALREADY_OPEN: "This post is already being boosted.",
  PREMIUM_REQUIRED: "Free boosts are part of Premium.",
  ENTITLEMENT_NOT_CONFIGURED:
    "Your plan doesn't include ad campaigns. Upgrade your subscription to submit.",
  ENTITLEMENT_QUOTA_EXCEEDED:
    "You've used all the ad campaigns in your plan for this period.",
  QUOTA_EXCEEDED: "You've used all the ad campaigns in your plan for this period.",
  UNSUPPORTED_MIME_TYPE: "Use a JPEG, PNG or WebP image, or an MP4 video.",
  FILE_TOO_LARGE: "That file is too large.",
  MEDIA_STORAGE_DISABLED: "Uploads aren't available right now.",
};

export function friendlyAdsMessage(error: unknown, fallback: string): string {
  if (ApiError.isApiError(error)) {
    const code = error.backendCode;
    if (code && MESSAGES[code]) return MESSAGES[code];
    if (error.isNetworkError) return "You appear to be offline. Check your connection and try again.";
    if (error.isForbidden) return "You don't have permission to do that.";
  }
  return fallback;
}

export const ADS_ERROR_CODES = Object.keys(MESSAGES);
