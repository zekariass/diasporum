/**
 * People API — members / followers / following pages, batched relationship
 * flags, follow-graph suggestions, another member's profile card and the
 * follow/block actions. Mirrors CommunityController.members + SocialController.
 */

import type { ApiClient } from '@/core/api/api-client';
import type { ProfileSummary } from '@/features/feed/types/feed-types';
import type { RelationshipView } from '@/features/profile/services/social-api';

export interface PeoplePage {
  items: ProfileSummary[];
  total: number;
  page: number;
  size: number;
}

/** SocialService.Suggestion */
export interface PersonSuggestion {
  profile: ProfileSummary;
  mutualCount: number;
  followsYou: boolean;
}

/** SocialService.ProfileView */
export interface PersonProfile {
  profile: ProfileSummary;
  followerCount: number;
  followingCount: number;
  relationship: RelationshipView;
  premiumBadge?: boolean;
}

/** Backend cap for one batched relationship lookup. */
export const RELATIONSHIP_BATCH = 100;

export function createPeopleApi(client: ApiClient) {
  return {
    /** `q` searches every member by name, username or bio. */
    members: (communityId: string, page = 0, size = 30, q?: string) =>
      client.get<PeoplePage>(
        `/api/v1/communities/${communityId}/members?page=${page}&s=${size}${q ? `&q=${encodeURIComponent(q)}` : ''}`,
        { authenticated: true }),

    followers: (page = 0, size = 30) =>
      client.get<PeoplePage>(
        `/api/v1/social/followers?page=${page}&s=${size}`,
        { authenticated: true }),

    following: (page = 0, size = 30) =>
      client.get<PeoplePage>(
        `/api/v1/social/following?page=${page}&s=${size}`,
        { authenticated: true }),

    relationship: (userId: string) =>
      client.get<RelationshipView>(
        `/api/v1/social/relationship/${userId}`,
        { authenticated: true }),

    /** One request for a whole page of rows (max RELATIONSHIP_BATCH ids). */
    relationships: (userIds: string[]) =>
      client.get<{ items: Record<string, RelationshipView> }>(
        `/api/v1/social/relationships?ids=${userIds.map(encodeURIComponent).join(',')}`,
        { authenticated: true }),

    suggestions: (size = 10) =>
      client.get<{ items: PersonSuggestion[] }>(
        `/api/v1/social/suggestions?size=${size}`,
        { authenticated: true }),

    profile: (userId: string) =>
      client.get<PersonProfile>(
        `/api/v1/social/profiles/${userId}`,
        { authenticated: true }),

    follow: (userId: string) =>
      client.post(`/api/v1/social/follows/${userId}`, {}, { authenticated: true }),

    unfollow: (userId: string) =>
      client.delete(`/api/v1/social/follows/${userId}`, { authenticated: true }),

    block: (userId: string) =>
      client.post(`/api/v1/social/blocks/${userId}`, {}, { authenticated: true }),

    unblock: (userId: string) =>
      client.delete(`/api/v1/social/blocks/${userId}`, { authenticated: true }),
  };
}

export type PeopleApi = ReturnType<typeof createPeopleApi>;
