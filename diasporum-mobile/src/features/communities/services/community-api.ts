/**
 * Community API service — memberships, active community, join/leave.
 */

import type { ApiClient } from "@/core/api/api-client";
import type {
  CommunityActionEligibility,
  CommunityActionKey,
  CommunityOverview,
  CommunityPreviewResponse,
  CommunityPulse,
  CommunityView,
  HomeMovePreview,
  MembershipView,
  MyCommunityAccess,
  OnboardingCompleteResponse,
} from "@/features/communities/types/community-types";

export function createCommunityApi(client: ApiClient) {
  return {
    /** All ACTIVE memberships for the current user. */
    myCommunities() {
      return client.get<{ items: MembershipView[] }>("/api/v1/me/communities", {
        authenticated: true,
      });
    },

    /** Communities eligible to join — filtered by origin country server-side. */
    availableCommunities() {
      return client.get<{ items: CommunityView[] }>(
        "/api/v1/me/communities/available",
        { authenticated: true },
      );
    },

    /** Current active community ID (null if not set). */
    activeCommunity() {
      return client.get<{ communityId: string | null }>(
        "/api/v1/me/active-community",
        { authenticated: true },
      );
    },

    /** Server-derived Default/Extended contexts and effective module capabilities. */
    myAccess() {
      return client.get<MyCommunityAccess>("/api/v1/communities/my-access", {
        authenticated: true,
      });
    },

    /** Preview Billing for an action in the server-resolved active community. */
    actionEligibility(actionKey: CommunityActionKey) {
      return client.get<CommunityActionEligibility>(
        `/api/v1/me/community-actions/${actionKey}/eligibility`,
        { authenticated: true },
      );
    },

    /** Set the active community — must already be an ACTIVE member. */
    setActiveCommunity(communityId: string) {
      return client.put<{ communityId: string }>(
        "/api/v1/me/active-community",
        { communityId },
        { authenticated: true },
      );
    },

    /** Card and page data for up to 50 communities: size, countries, followed members. */
    overview(ids: string[]) {
      return client.get<{ items: CommunityOverview[] }>(
        `/api/v1/communities/overview?ids=${ids.map(encodeURIComponent).join(",")}`,
        { authenticated: true },
      );
    },

    /** Join a community — idempotent; returns existing membership if already joined. */
    join(communityId: string) {
      return client.post<MembershipView>(
        `/api/v1/communities/${communityId}/join`,
        undefined,
        { authenticated: true },
      );
    },

    /** Leave a community. */
    leave(communityId: string) {
      return client.delete<void>(
        `/api/v1/communities/${communityId}/membership`,
        { authenticated: true },
      );
    },

    /** Aggregated "pulse" for the feed card — member stats, next event, open
     *  help, suggested members. `exclude` asks the server for a different
     *  suggestion draw than the ids the card is already showing. */
    pulse(communityId: string, exclude?: string[]) {
      const q = exclude?.length
        ? `?exclude=${exclude.map(encodeURIComponent).join(",")}`
        : "";
      return client.get<CommunityPulse>(
        `/api/v1/communities/${communityId}/pulse${q}`,
        { authenticated: true },
      );
    },

    /** Community details (taxonomy view — public reference data). */
    community(communityId: string) {
      return client.get<CommunityView>(
        `/api/v1/taxonomy/communities/${communityId}`,
        { authenticated: true },
      );
    },

    /** Membership record for a specific community. */
    membership(communityId: string) {
      return client.get<MembershipView>(
        `/api/v1/communities/${communityId}/membership`,
        { authenticated: true },
      );
    },

    /** Community the user will auto-join — derived from origin + current country. */
    communityPreview() {
      return client.get<CommunityPreviewResponse>(
        "/api/v1/me/community-preview",
        { authenticated: true },
      );
    },

    /** What saving these countries would do; omitted ones stay as they are. */
    previewMove(
      countries: { originCountryId?: string; currentCountryId?: string } = {},
    ) {
      const query = Object.entries(countries)
        .filter(([, id]) => id)
        .map(([key, id]) => `${key}=${encodeURIComponent(id as string)}`)
        .join("&");
      return client.get<HomeMovePreview>(
        `/api/v1/me/community-move${query ? `?${query}` : ""}`,
        { authenticated: true },
      );
    },

    /** Onboarding when the pair of countries has no community yet. */
    startWithoutHome(communityIds: string[], notifyMe: boolean) {
      return client.post<void>(
        "/api/v1/me/onboarding/read-only",
        { communityIds, notifyMe },
        { authenticated: true },
      );
    },

    waitlist() {
      return client.get<{ waiting: boolean }>("/api/v1/me/community-waitlist", {
        authenticated: true,
      });
    },

    /** Ask to be told when a community for my countries opens, or stop asking. */
    setWaiting(waiting: boolean) {
      return waiting
        ? client.put<{ waiting: boolean }>("/api/v1/me/community-waitlist", undefined, {
            authenticated: true,
          })
        : client.delete<void>("/api/v1/me/community-waitlist", { authenticated: true });
    },

    /** Completes onboarding: creates membership + sets default/active community. Idempotent. */
    completeOnboarding() {
      return client.post<OnboardingCompleteResponse>(
        "/api/v1/me/onboarding/complete",
        undefined,
        { authenticated: true },
      );
    },
  };
}

export type CommunityApi = ReturnType<typeof createCommunityApi>;
