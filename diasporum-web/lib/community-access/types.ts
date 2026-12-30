/** `CommunityAccessAdminController` (`/api/v1/admin/community-access/**`) views. No imports. */

/**
 * Community modules (`CommunityAccessPolicyService.MODULES`). The backend has no endpoint that
 * lists them, so this mirrors it; an unknown key is refused with UNKNOWN_COMMUNITY_MODULE.
 */
export const COMMUNITY_MODULES = [
  "FEED",
  "REELS",
  "MATCHMAKING",
  "COMMUNITY_HELP",
  "BUSINESS_DIRECTORY",
  "EVENTS",
  "SHOP_MARKETPLACE",
  "GENERAL_CHAT",
  "VOICE_ROOMS",
  "PEOPLE",
] as const;
export type CommunityModule = (typeof COMMUNITY_MODULES)[number];

/** Modules members also get in their extended (non-default) communities. Matchmaking only when the community shares their country. */
export const EXTENDED_MODULES: readonly string[] = ["FEED", "REELS", "MATCHMAKING", "COMMUNITY_HELP"];

/** `CommunityAccessAdminService.ModuleFlagView`: one stored flag at exactly one scope. */
export interface ModuleFlag {
  moduleKey: string;
  flagKey: string;
  countryId: string | null;
  communityId: string | null;
  enabled: boolean;
  updatedAt: string;
}

/** Where a flag is set: everywhere, a destination country, or one community. */
export type AccessScope =
  | { kind: "global" }
  | { kind: "country"; countryId: string }
  | { kind: "community"; communityId: string; destinationCountryId: string };
