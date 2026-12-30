export type MatchmakingStatus =
  | "DRAFT"
  | "ACTIVE"
  | "PAUSED"
  | "SUSPENDED"
  | "DELETED";
export type SwipeAction = "LIKE" | "PASS";
export type SwipeStatus = "ACTIVE" | "WITHDRAWN" | "REWOUND";
export type MatchStatus = "MATCHED" | "UNMATCHED" | "CLOSED" | "BLOCKED";
export type ProfileMediaKind = "PHOTO" | "VIDEO";

/** One owned gallery item; `url` is presigned. */
export interface MatchmakingProfilePhoto {
  id: string;
  mediaId: string;
  kind: ProfileMediaKind;
  sortOrder: number;
  isPrimary: boolean;
  url: string | null;
  /** Videos only. */
  durationMs: number | null;
}

/** Photos and videos plus the backend-configured limits for each. */
export interface MatchmakingPhotoList {
  photos: MatchmakingProfilePhoto[];
  maxPhotos: number;
  maxVideos: number;
  maxVideoDurationMs: number;
  /** Switched off by the server when the last photo is removed. */
  photosPublic: boolean;
}

export interface MatchmakingProfile {
  userId: string;
  genderKey: string;
  addressId: string | null;
  nationalityCountryId: string | null;
  religionId: string | null;
  educationLevel: string | null;
  occupation: string | null;
  relationshipIntention: string | null;
  maritalStatus: string | null;
  hasChildren: boolean | null;
  wantsChildren: string | null;
  smoking: string | null;
  drinking: string | null;
  activityLevel: string | null;
  heightCm: number | null;
  marriageTimeline: string | null;
  longDistanceRelationship: boolean | null;
  religionImportance: string | null;
  willingToRelocate: boolean | null;
  /** Everyone in Dating may see the photos; off means the avatar is shown. */
  photosPublic: boolean;
  /** Show the account name instead of the nickname. */
  showRealName: boolean;
  showCity: boolean;
  /** The dating nickname. */
  anonymousAlias: string;
  avatarKey: string | null;
  /** Dating-only bio, separate from the main Diasporum profile. */
  bio: string | null;
  verificationStatus:
    | "NOT_VERIFIED"
    | "PENDING"
    | "VERIFIED"
    | "REJECTED"
    | "REVOKED";
  status: MatchmakingStatus;
  activatedAt: string | null;
  lastActiveAt: string | null;
  createdAt: string;
  updatedAt: string;
  photos: MatchmakingProfilePhoto[];
  maxProfilePhotos: number;
}

/**
 * Photos are managed exclusively through the /profile/photos endpoints —
 * they are never part of the profile write request.
 */
export type MatchmakingProfileRequest = Omit<
  MatchmakingProfile,
  | "userId"
  | "verificationStatus"
  | "activatedAt"
  | "lastActiveAt"
  | "createdAt"
  | "updatedAt"
  | "photos"
  | "maxProfilePhotos"
> & { status: "DRAFT" | "ACTIVE" | "PAUSED" };

export interface SharedProfileDraft {
  city: string;
  currentCountryId: string | null;
  interestIds: string[];
  languageIds: string[];
}

/** Gender is derived server-side (automatic opposite-gender discovery).
 *  `communityIds` are the same-origin communities the member dates in —
 *  the selection controls both whose profiles appear and where the member's
 *  own profile is visible; empty keeps the current-community default. */
export interface MatchmakingPreferences {
  userId: string;
  minAge: number;
  maxAge: number;
  maxDistanceKm: number | null;
  showVerifiedOnly: boolean;
  hasChildrenPreference: "ANY" | "YES" | "NO";
  wantsChildrenPreference: "ANY" | "YES" | "NO" | "UNSURE";
  religionIds: string[];
  languageIds: string[];
  communityIds: string[];
}

export type MatchmakingPreferencesRequest = Omit<
  MatchmakingPreferences,
  "userId"
>;

/**
 * One photo or video this viewer may see. The server leaves hidden media out
 * entirely, so the client never receives a URL it must not show.
 */
export interface PublicPhoto {
  url: string | null;
  kind: ProfileMediaKind;
  isPrimary: boolean;
  sortOrder: number;
  durationMs: number | null;
}

export interface PublicMatchmakingProfile {
  bio?: string | null;
  city?: string | null;
  country?: string | null;
  interests?: string[];
  languages?: string[];
  /** A per-viewer handle, never the account id. */
  userId: string;
  /** The nickname unless `nameRevealed`. */
  displayName: string;
  avatarKey: string | null;
  photoUrl: string | null;
  photos: PublicPhoto[];
  /** The member has photos this viewer may not see yet. */
  hasHiddenPhotos: boolean;
  nameRevealed: boolean;
  genderKey: string;
  age: number | null;
  nationalityCountryId: string | null;
  religionId: string | null;
  educationLevel: string | null;
  occupation: string | null;
  relationshipIntention: string | null;
  maritalStatus: string | null;
  hasChildren: boolean | null;
  wantsChildren: string | null;
  smoking: string | null;
  drinking: string | null;
  activityLevel: string | null;
  heightCm: number | null;
  marriageTimeline: string | null;
  longDistanceRelationship: boolean | null;
  religionImportance: string | null;
  willingToRelocate: boolean | null;
  verificationStatus: string;
  /**
   * Presence — optional. `online` is only populated when the backend confirms
   * realtime presence for this viewer; `lastActiveAt` is the server-reported
   * last-active timestamp when supported. Clients must never infer online
   * state from `lastActiveAt` — the two fields answer different questions.
   */
  online?: boolean;
  lastActiveAt?: string | null;
  /** The dating community a discovery result was found in. */
  communityName?: string | null;
}

export type RevealState =
  | "NONE"
  | "REQUEST_SENT"
  | "REQUEST_RECEIVED"
  | "REVEALED";

/** Why asking for a reveal is not possible right now. */
export type RevealBlock =
  | "PHOTOS_ALREADY_VISIBLE"
  | "OWN_PHOTO_REQUIRED"
  | "COOLDOWN";

/** The private photo reveal between two matched people, seen by one of them. */
export interface RevealView {
  state: RevealState;
  requestedAt: string | null;
  revealedAt: string | null;
  /** Neither person can hide the photos again before this time. */
  lockedUntil: string | null;
  canHide: boolean;
  canRequest: boolean;
  blockedBy: RevealBlock | null;
  nextRequestAt: string | null;
  /** The configured lock, for explaining the rule before it starts. */
  lockSeconds: number;
  ownPhotosPublic: boolean;
}

export interface MatchView {
  id: string;
  status: MatchStatus;
  other: PublicMatchmakingProfile;
  matchedAt: string;
  closedAt: string | null;
  conversationId: string | null;
  /** Null once the match has ended. */
  reveal: RevealView | null;
}

export interface SwipeResult {
  action: SwipeAction;
  status: SwipeStatus;
  matched: boolean;
  matchId: string | null;
  conversationId: string | null;
}

export type EligibilityReason =
  | "ELIGIBLE"
  /** No stored date of birth — the DOB form must be completed first. */
  | "DOB_REQUIRED"
  | "AGE_CONFIRMATION_REQUIRED"
  | "NO_PROFILE"
  | "PROFILE_INCOMPLETE"
  | "PROFILE_PAUSED"
  | "PROFILE_SUSPENDED"
  | "PROFILE_DELETED"
  /** A birth date exists but fails the 18+ check. */
  | "NOT_ADULT"
  | "DISCOVERY_OPT_IN_REQUIRED";

/** Server-computed Dating entry state — the backend decides which flow applies. */
export interface MatchmakingEligibility {
  eligible: boolean;
  reason: EligibilityReason;
  profileStatus: MatchmakingStatus | null;
  verificationStatus: MatchmakingProfile["verificationStatus"] | null;
  adult: boolean;
  hasDateOfBirth: boolean;
  discoveryOptIn: boolean;
  hasPreferences: boolean;
}

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

/** Filters that come with Premium. An empty list or null means any. */
export interface ExtraFilters {
  intentions: string[];
  timelines: string[];
  education: string[];
  smoking: string[];
  drinking: string[];
  minHeightCm: number | null;
  maxHeightCm: number | null;
}

export interface ExtraFiltersView {
  included: boolean;
  filters: ExtraFilters;
}

/** `limit`/`remaining` null means no limit. */
export interface ProfileBoostView {
  included: boolean;
  hours: number;
  limit: number | null;
  remaining: number | null;
  activeUntil: string | null;
}

export interface ReferenceOption {
  id: string;
  label: string;
}

/** A platform avatar shown while photos are private. */
export interface AvatarOption {
  key: string;
  label: string;
  genderKey: string | null;
}

export interface DiscoveryCountry {
  id: string;
  name: string;
  flagEmoji: string | null;
  home: boolean;
}

/** DATING: already dating there. JOINED: a member, dating off. */
export type DiscoveryCommunityState = "DATING" | "JOINED" | "NOT_JOINED";

export interface DiscoveryCommunity {
  id: string;
  name: string;
  countryId: string;
  state: DiscoveryCommunityState;
}

/** Choices for the country and community pickers above discovery. */
export interface DiscoveryOptions {
  countries: DiscoveryCountry[];
  communities: DiscoveryCommunity[];
}

export interface DiscoveryFilter {
  countryId?: string | null;
  communityId?: string | null;
}

export interface PrivateAddressOption extends ReferenceOption {
  countryId: string;
}

export interface MatchmakingReferenceData {
  genders: ReferenceOption[];
  religions: ReferenceOption[];
  countries: ReferenceOption[];
  languages: ReferenceOption[];
  addresses: PrivateAddressOption[];
  profileOptions?: Record<string, ReferenceOption[]>;
  maxProfilePhotos: number;
  avatars?: AvatarOption[];
}

export interface PrivacySettings {
  allowMatchmakingDiscovery: boolean;
}

/** Minimal identity of a blocked member for the management screen. */
export interface BlockedUser {
  id: string;
  username: string | null;
  displayName: string | null;
}
