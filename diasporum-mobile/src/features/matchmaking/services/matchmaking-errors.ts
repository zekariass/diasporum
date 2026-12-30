import { ApiError } from '@/core/api/api-error';

export function isMissingResource(error: unknown): boolean {
  return ApiError.isApiError(error) && error.isNotFound;
}

/**
 * Maps backend machine codes (ResponseStatusException reasons like
 * FEATURE_NOT_ENTITLED) to member-facing copy. backendCode is authoritative;
 * error.message mirrors it for this API. Anything unmapped resolves to the
 * call-site fallback so raw codes/HTTP statuses never reach the UI.
 */
export function matchmakingError(error: unknown, fallback: string): string {
  if (!ApiError.isApiError(error)) return fallback;
  const code = (error.backendCode ?? error.message ?? '').toUpperCase();

  if (/PREMIUM_REQUIRED/.test(code)) {
    return 'This is part of Premium.';
  }
  if (/PASS_NOT_ACTIVE/.test(code)) {
    return 'They are no longer in this list.';
  }
  if (/MATCHMAKING_BOOST_ACTIVE/.test(code)) {
    return 'Your profile is already being boosted.';
  }
  if (/ENTITLEMENT|ENTITLED|QUOTA/.test(code)) {
    return 'This action is not included in your plan right now. Check your subscription or try again after your allowance resets.';
  }
  if (/NOT_ELIGIBLE|ADULT|AGE_ELIGIBILITY/.test(code)) {
    return 'Dating requires a confirmed adult profile and discovery opt-in.';
  }
  if (/PREFERENCES_REQUIRED|PREFERENCES_NOT_FOUND/.test(code)) {
    return 'Save your dating preferences before continuing.';
  }
  if (/DISCOVERY_LOCATION/.test(code)) {
    return 'A distance limit needs your approximate location. Allow it, or clear the distance filter.';
  }
  if (/INVALID_MATCHMAKING_AVATAR/.test(code)) {
    return 'That avatar is no longer available. Choose another one.';
  }
  if (/PHOTOS_ALREADY_VISIBLE/.test(code)) {
    return 'You can already see each other’s photos.';
  }
  if (/REVEAL_COOLDOWN/.test(code)) {
    return 'You asked recently. Give them some time before asking again.';
  }
  if (/REVEAL_LOCKED/.test(code)) {
    return 'Photos cannot be hidden again yet.';
  }
  if (/REVEAL_OTHER_PHOTO_MISSING/.test(code)) {
    return 'They no longer have a photo to show.';
  }
  if (/REVEAL_NOT_(REQUESTED|ACTIVE)/.test(code)) {
    return 'That photo request is no longer open.';
  }
  if (/VIDEO_LIMIT_REACHED/.test(code)) {
    return 'You have reached the maximum number of videos.';
  }
  if (/VIDEO_TOO_LONG/.test(code)) {
    return 'That video is too long. Choose a shorter one.';
  }
  if (/PRIMARY_MUST_BE_PHOTO/.test(code)) {
    return 'Your main picture must be a photo, not a video.';
  }
  if (/COMMUNITY_NOT_SELECTED/.test(code)) {
    return 'Turn on dating in that community to see people there.';
  }
  if (/PHOTO_NOT_READY/.test(code)) {
    return 'Your selected photo is still processing. Wait for it to be ready, then try again.';
  }
  if (/PRIMARY_PHOTO_REQUIRED|MATCHMAKING_PHOTO_REQUIRED/.test(code)) {
    return 'Add a photo first.';
  }
  if (/PHOTO_LIMIT_REACHED/.test(code)) {
    return 'You have reached the maximum number of photos.';
  }
  if (/PROFILES_INCOMPATIBLE/.test(code)) {
    return 'You cannot interact with this profile.';
  }
  if (/PROFILE_NOT_FOUND|MATCH_NOT_FOUND|PHOTO_NOT_FOUND/.test(code)) {
    return 'This is no longer available.';
  }
  if (/SWIPE_CONFLICT|MATCH_NOT_ACTIVE|LIKE_NOT_ACTIVE|PHOTO_ALREADY_ATTACHED/.test(code)) {
    return 'This can no longer be changed.';
  }
  if (/REWIND_NOT_AVAILABLE/.test(code)) {
    return 'There is no swipe to rewind.';
  }
  if (/PROFILE_NOT_EDITABLE/.test(code)) {
    return 'Your dating profile cannot be edited right now.';
  }
  if (/MODULE_NOT_AVAILABLE|COMMUNITY_ACCESS_DENIED|COMMUNITY_INACTIVE|COMMUNITY_NOT_FOUND|NOT_A_MEMBER|ORIGIN_MISMATCH/.test(code)) {
    return 'Dating is not available in that community.';
  }
  if (/ACCOUNT_NOT_ACTIVE/.test(code)) {
    return 'Your account is not active.';
  }
  if (/INVALID_|VALIDATION|TOO_LONG/.test(code)) {
    return 'Check your answers and try again.';
  }

  if (error.isUnauthenticated) return 'Sign in again to continue.';
  if (error.isNetworkError) return 'You appear to be offline. Reconnect and try again.';
  if (error.code === 'SERVER_ERROR') return 'Something went wrong on our side. Please try again.';
  return fallback;
}
