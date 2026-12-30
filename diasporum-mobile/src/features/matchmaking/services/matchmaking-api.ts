import type { ApiClient } from "@/core/api/api-client";
import type {
  ExtraFilters,
  ExtraFiltersView,
  ProfileBoostView,
  BlockedUser,
  DiscoveryFilter,
  DiscoveryOptions,
  MatchmakingEligibility,
  MatchmakingPhotoList,
  MatchmakingPreferences,
  MatchmakingPreferencesRequest,
  MatchmakingProfile,
  MatchmakingProfileRequest,
  MatchmakingReferenceData,
  MatchView,
  Page,
  PrivacySettings,
  PublicMatchmakingProfile,
  SwipeAction,
  SwipeResult,
} from "../types/matchmaking-types";

const ROOT = "/api/v1/matchmaking";
const AUTH = { authenticated: true } as const;

function page(path: string, cursor?: string, limit = 20): string {
  return `${path}?limit=${limit}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`;
}

const param = (name: string, value?: string | null) =>
  value ? `&${name}=${encodeURIComponent(value)}` : "";

export function createMatchmakingApi(client: ApiClient) {
  const reveal = (matchId: string, step = "") =>
    client.post<MatchView>(
      `${ROOT}/matches/${encodeURIComponent(matchId)}/reveal${step}`,
      {},
      AUTH,
    );
  return {
    eligibility: () =>
      client.get<MatchmakingEligibility>(`${ROOT}/eligibility`, AUTH),
    profile: () => client.get<MatchmakingProfile>(`${ROOT}/profile`, AUTH),
    preview: () =>
      client.get<PublicMatchmakingProfile>(`${ROOT}/profile/preview`, AUTH),
    saveProfile: (profile: MatchmakingProfileRequest) =>
      client.put<MatchmakingProfile>(`${ROOT}/profile`, profile, AUTH),
    deleteProfile: () => client.delete<void>(`${ROOT}/profile`, AUTH),
    photos: () => client.get<MatchmakingPhotoList>(`${ROOT}/profile/photos`, AUTH),
    addPhoto: (mediaId: string) =>
      client.post<MatchmakingPhotoList>(
        `${ROOT}/profile/photos`,
        { mediaId },
        AUTH,
      ),
    setPrimaryPhoto: (photoId: string) =>
      client.put<MatchmakingPhotoList>(
        `${ROOT}/profile/photos/${encodeURIComponent(photoId)}/primary`,
        {},
        AUTH,
      ),
    reorderPhotos: (photoIds: string[]) =>
      client.put<MatchmakingPhotoList>(
        `${ROOT}/profile/photos/order`,
        { photoIds },
        AUTH,
      ),
    deletePhoto: (photoId: string) =>
      client.delete<MatchmakingPhotoList>(
        `${ROOT}/profile/photos/${encodeURIComponent(photoId)}`,
        AUTH,
      ),
    preferences: () =>
      client.get<MatchmakingPreferences>(`${ROOT}/preferences`, AUTH),
    savePreferences: (preferences: MatchmakingPreferencesRequest) =>
      client.put<MatchmakingPreferences>(
        `${ROOT}/preferences`,
        preferences,
        AUTH,
      ),
    referenceData: () =>
      client.get<MatchmakingReferenceData>(`${ROOT}/reference-data`, AUTH),
    discover: (filter: DiscoveryFilter = {}, cursor?: string) =>
      client.get<Page<PublicMatchmakingProfile>>(
        page(`${ROOT}/discover`, cursor) +
          param("countryId", filter.countryId) +
          param("communityId", filter.communityId),
        AUTH,
      ),
    discoveryOptions: () =>
      client.get<DiscoveryOptions>(`${ROOT}/discovery-options`, AUTH),
    candidate: (userId: string) =>
      client.get<PublicMatchmakingProfile>(
        `${ROOT}/profiles/${encodeURIComponent(userId)}`,
        AUTH,
      ),
    sentLikes: (cursor?: string) =>
      client.get<Page<PublicMatchmakingProfile>>(
        page(`${ROOT}/likes/sent`, cursor),
        AUTH,
      ),
    receivedLikes: (cursor?: string) =>
      client.get<Page<PublicMatchmakingProfile>>(
        page(`${ROOT}/likes/received`, cursor),
        AUTH,
      ),
    swipe: (targetUserId: string, action: SwipeAction) =>
      client.post<SwipeResult>(
        `${ROOT}/swipes`,
        { targetUserId, action },
        AUTH,
      ),
    /**
     * "Not for now": puts a candidate aside without passing. Discovery shows
     * them again after everyone not yet seen; a like or pass replaces it.
     */
    defer: (targetUserId: string) =>
      client.post<void>(`${ROOT}/deferrals`, { targetUserId }, AUTH),
    cancelLike: (targetUserId: string) =>
      client.delete<SwipeResult>(
        `${ROOT}/likes/${encodeURIComponent(targetUserId)}`,
        AUTH,
      ),
    rewind: () => client.post<SwipeResult>(`${ROOT}/rewind`, {}, AUTH),
    /** People passed on before, newest first. Premium. */
    passes: (cursor?: string) =>
      client.get<Page<PublicMatchmakingProfile>>(page(`${ROOT}/passes`, cursor), AUTH),
    bringBack: (candidateId: string) =>
      client.delete<SwipeResult>(`${ROOT}/passes/${encodeURIComponent(candidateId)}`, AUTH),
    extraFilters: () => client.get<ExtraFiltersView>(`${ROOT}/extra-filters`, AUTH),
    saveExtraFilters: (filters: ExtraFilters) =>
      client.put<ExtraFiltersView>(`${ROOT}/extra-filters`, filters, AUTH),
    profileBoost: () => client.get<ProfileBoostView>(`${ROOT}/boost`, AUTH),
    startProfileBoost: () => client.post<ProfileBoostView>(`${ROOT}/boost`, {}, AUTH),
    matches: (cursor?: string) =>
      client.get<Page<MatchView>>(page(`${ROOT}/matches`, cursor), AUTH),
    match: (matchId: string) =>
      client.get<MatchView>(
        `${ROOT}/matches/${encodeURIComponent(matchId)}`,
        AUTH,
      ),
    /** Asks to exchange photos; if they already asked, both are revealed. */
    requestReveal: (matchId: string) => reveal(matchId),
    acceptReveal: (matchId: string) => reveal(matchId, "/accept"),
    declineReveal: (matchId: string) => reveal(matchId, "/decline"),
    cancelReveal: (matchId: string) => reveal(matchId, "/cancel"),
    /** Hides both people's photos again, once the lock has passed. */
    hideReveal: (matchId: string) => reveal(matchId, "/hide"),
    unmatch: (matchId: string, reason?: string) =>
      client.post<MatchView>(
        `${ROOT}/matches/${encodeURIComponent(matchId)}/unmatch`,
        reason ? { reason } : {},
        AUTH,
      ),
    reportProfile: (userId: string, reason: string, details?: string) =>
      client.post<{ id: string }>(
        `${ROOT}/profiles/${encodeURIComponent(userId)}/report`,
        { reason, ...(details ? { details } : {}) },
        AUTH,
      ),
    reportMatch: (matchId: string, reason: string, details?: string) =>
      client.post<{ id: string }>(
        `${ROOT}/matches/${encodeURIComponent(matchId)}/report`,
        { reason, ...(details ? { details } : {}) },
        AUTH,
      ),
    privacy: () =>
      client.get<PrivacySettings>("/api/v1/me/privacy-settings", AUTH),
    setDiscoveryOptIn: (allowMatchmakingDiscovery: boolean) =>
      client.patch<PrivacySettings>(
        "/api/v1/me/privacy-settings",
        { allowMatchmakingDiscovery },
        AUTH,
      ),
    // Dating ids are per-viewer handles, so blocking goes through the dating API,
    // which decodes the handle and keeps the block out of the named social list.
    block: (candidateId: string) =>
      client.post<{ blocked: boolean }>(
        `${ROOT}/blocks/${encodeURIComponent(candidateId)}`,
        {},
        AUTH,
      ),
    unblock: (candidateId: string) =>
      client.delete<void>(
        `${ROOT}/blocks/${encodeURIComponent(candidateId)}`,
        AUTH,
      ),
    blockedUsers: () =>
      client.get<{ items: BlockedUser[] }>(`${ROOT}/blocked`, AUTH),
  };
}

export type MatchmakingApi = ReturnType<typeof createMatchmakingApi>;
