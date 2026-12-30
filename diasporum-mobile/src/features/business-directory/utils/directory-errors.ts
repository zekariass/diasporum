/**
 * Friendly copy for Business Directory failures. Screens never show raw
 * backend codes (NOT_BUSINESS_MANAGER, REVIEW_ALREADY_EXISTS …): known codes
 * get specific copy, other ApiErrors fall back to their safe `userMessage`,
 * and anything else to the caller's fallback.
 */
import { ApiError } from "@/core/api/api-error";

/** An error whose message was written for end users (safe to display). */
export class DirectoryUserError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DirectoryUserError";
  }
}

const MESSAGES: Record<string, string> = {
  // access
  NOT_BUSINESS_MANAGER: "Only people who manage this business can do that.",
  BUSINESS_ROLE_REQUIRED:
    "You need an owner, administrator or editor role in that Business Account.",
  BUSINESS_PROFILE_LIMIT:
    "Your plan has no room for another business profile. Close one, or contact us for a bigger plan.",
  BUSINESS_LOCATION_LIMIT:
    "Your plan has no room for another location. Remove one, or contact us for a bigger plan.",
  BUSINESS_NOT_FOUND: "This business is no longer available.",
  NOT_A_MEMBER: "You can only choose communities you belong to.",
  // lifecycle
  CATEGORY_REQUIRED: "Choose a category before publishing.",
  INVALID_CATEGORY: "That category isn't available in this country. Choose another one.",
  CATEGORY_NOT_FOUND: "That category isn't available any more. Choose another one.",
  BUSINESS_NOT_DRAFT: "This profile is already published.",
  BUSINESS_NOT_PUBLISHED: "This profile is already a draft.",
  COUNTRY_REQUIRED: "Add your current country to your profile before creating a business.",
  INVALID_COUNTRY: "Business profiles aren't available in your country yet.",
  // profile fields
  NAME_INVALID: "Enter a business name of up to 180 characters.",
  DESCRIPTION_INVALID: "Enter a description of up to 8,000 characters.",
  PHONE_INVALID: "Enter a valid phone number, for example +49 30 1234567.",
  EMAIL_INVALID: "Enter a valid email address.",
  WEBSITE_INVALID: "Enter a full website address starting with http:// or https://.",
  INVALID_VISIBILITY: "Choose who can see this profile.",
  COMMUNITIES_REQUIRED: "Choose at least one community.",
  COMMUNITY_NOT_ALLOWED: "A community can only be chosen for one-community profiles.",
  COMMUNITY_NOT_FOUND: "That community isn't available any more.",
  COMMUNITY_COUNTRY_MISMATCH: "Choose a community in this business's country.",
  // branches
  ADDRESS_REQUIRED: "Add a street address, a city or a full address.",
  ADDRESS_LINE_INVALID: "Address lines can be up to 240 characters.",
  CITY_INVALID: "The city can be up to 120 characters.",
  REGION_INVALID: "The region can be up to 120 characters.",
  POSTAL_CODE_INVALID: "The postal code can be up to 40 characters.",
  ADDRESS_INVALID: "The full address can be up to 1,000 characters.",
  COORDINATES_REQUIRED: "Enter both latitude and longitude, or leave both empty.",
  INVALID_COORDINATES: "Those coordinates aren't valid. Latitude runs from -90 to 90 and longitude from -180 to 180.",
  COORDINATES_CONFLICT: "Remove the map pin or enter new coordinates, not both.",
  INVALID_TIMEZONE: "Choose a time zone by name, such as Europe/Berlin. Offsets like +05:00 aren't supported.",
  BRANCH_LIMIT_REACHED: "This business has reached the limit of 50 active branches. Remove one to add another.",
  OPEN_CLOSE_TIME_REQUIRED: "Add opening and closing times for every open day.",
  INVALID_OPENING_HOURS: "Those opening hours couldn't be saved. Check each day.",
  INVALID_DAY_OF_WEEK: "Those opening hours couldn't be saved. Check each day.",
  BRANCH_NOT_FOUND: "This branch is no longer available.",
  // discovery
  INVALID_RADIUS: "Choose a search radius of up to 100 km.",
  INVALID_MIN_RATING: "Choose a minimum rating from 1 to 5 stars.",
  INVALID_CURSOR: "The list changed while you were scrolling. Pull down to refresh.",
  INVALID_SORT: "That sort option isn't available.",
  // media
  MEDIA_NOT_READY: "The image is still processing. Try again in a moment.",
  MEDIA_WRONG_PURPOSE: "That image can't be used for a business profile.",
  MEDIA_NOT_OWNED: "You can only use images you uploaded.",
  MEDIA_NOT_FOUND: "That image is no longer available.",
  BUSINESS_MEDIA_NOT_FOUND: "That image is no longer attached to this business.",
  INVALID_MEDIA_ROLE: "That image role isn't supported.",
  INVALID_SORT_ORDER: "That image position isn't supported.",
  BUSINESS_MEDIA_LIMIT: "This profile has reached the limit of 30 photos. Remove one to add another.",
  // engagement
  BUSINESS_MANAGER_CANNOT_REVIEW:
    "You're part of the account that runs this business, so you can't review it.",
  REVIEW_ALREADY_EXISTS:
    "You've already reviewed this business. Edit your existing review instead.",
  RATING_INVALID: "Choose a rating from 1 to 5 stars.",
  REVIEW_TOO_LONG: "Reviews can be up to 4,000 characters.",
  REVIEW_RESPONSE_TOO_LONG: "Responses can be up to 4,000 characters.",
  REVIEW_NOT_FOUND: "This review is no longer available.",
  NOT_REVIEW_OWNER: "You can only change your own review.",
  CANNOT_CONTACT_OWN_BUSINESS: "This is your own business, so there's no one to message.",
  REPORT_DUPLICATE: "You've already reported this. Our moderators are looking into it.",
  REPORT_DETAILS_TOO_LONG: "Report details can be up to 4,000 characters.",
  INVALID_REPORT_REASON: "Choose a reason for your report.",
  // verification
  VERIFICATION_REQUEST_NOT_ALLOWED:
    "Verification can't be requested right now. A request may already be in review.",
  INVALID_VERIFICATION_TRANSITION:
    "Verification can't be requested right now. A request may already be in review.",
  CANNOT_VERIFY_OWN_BUSINESS: "You can't verify your own business.",
};

/** Friendly copy for a known backend code, or null. */
export function messageForCode(code: string | undefined | null): string | null {
  if (!code) return null;
  return MESSAGES[code] ?? null;
}

/** Display-safe message for any failure. */
export function directoryErrorMessage(cause: unknown, fallback: string): string {
  if (cause instanceof DirectoryUserError) return cause.message;
  if (ApiError.isApiError(cause)) {
    return messageForCode(cause.backendCode) ?? cause.userMessage ?? fallback;
  }
  return fallback;
}

/** Backend code of a failure, if any (for field mapping). */
export function backendCode(cause: unknown): string | undefined {
  return ApiError.isApiError(cause) ? cause.backendCode : undefined;
}
