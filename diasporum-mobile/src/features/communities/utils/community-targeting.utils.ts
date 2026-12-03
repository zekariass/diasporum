/**
 * Community-targeting utilities — structural mappers between the reusable
 * `CommunityTargeting` model and the real per-feature API contracts, plus
 * shared validation (duplicates, empty selections, limits).
 *
 * These helpers never decide what a feature supports — each feature passes
 * the modes its backend contract can persist, and the backend stays
 * authoritative on membership, entitlement and quota checks.
 */

import type { SessionState } from "@/core/session/session-types";
import type {
  CommunityAccessContext,
  CommunityView,
} from "../types/community-types";
import type {
  CommunityRef,
  CommunityTargeting,
  CommunityTargetingMode,
} from "../types/community-targeting.types";

// ---- structural mappers: API records -> CommunityRef ----

export function communityRefFromView(view: CommunityView): CommunityRef {
  return {
    id: view.id,
    name: view.name,
    slug: view.slug,
    originCountryId: view.originCountryId,
    destinationCountryId: view.destinationCountryId,
    description: view.description,
  };
}

export function communityRefFromAccessContext(
  context: CommunityAccessContext,
): CommunityRef {
  return {
    id: context.communityId,
    name: context.communityName,
    originCountryId: context.originCountryId,
    destinationCountryId: context.destinationCountryId,
    accessType: context.accessType,
  };
}

/**
 * The communities the user may select as publish targets: their ACTIVE
 * memberships resolved to names/countries via the session access snapshot
 * (`my-access` is the server-resolved Default/Extended view — contexts that
 * fail server-side gating are already absent). No extra network calls.
 */
export function joinedCommunityRefs(
  session: SessionState | null | undefined,
): CommunityRef[] {
  const contexts = session?.access?.communities ?? [];
  const byId = new Map(contexts.map((c) => [c.communityId, c] as const));
  return (session?.memberships ?? [])
    .filter((m) => m.status === "ACTIVE")
    .map((m) => byId.get(m.communityId))
    .filter((c): c is CommunityAccessContext => c != null)
    .map(communityRefFromAccessContext);
}

/** De-duplicated id list, preserving first-seen order. */
export function dedupeIds(ids: readonly string[]): string[] {
  return [...new Set(ids)];
}

// ---- CommunityTargeting builders ----

export function primaryCommunityTargeting(
  communityId: string,
): CommunityTargeting {
  return { mode: "PRIMARY_COMMUNITY", communityId };
}

export function selectedCommunitiesTargeting(
  communityIds: readonly string[],
): CommunityTargeting {
  return { mode: "SELECTED_COMMUNITIES", communityIds: dedupeIds(communityIds) };
}

export function allSameOriginTargeting(
  originCountryId: string,
): CommunityTargeting {
  return { mode: "ALL_SAME_ORIGIN", originCountryId };
}

export function allSameCurrentCountryTargeting(
  destinationCountryId: string,
): CommunityTargeting {
  return { mode: "ALL_SAME_CURRENT_COUNTRY", destinationCountryId };
}

// ---- feed API adapter ----

/**
 * Feed's `target_mode` contract (feed_posts.target_mode CHECK constraint —
 * kept as a local literal union so this module doesn't import feed internals;
 * it is structurally identical to feed-types `TargetMode`).
 */
export type FeedTargetMode =
  | "SINGLE_COMMUNITY"
  | "SELECTED_COMMUNITIES"
  | "ALL_SAME_ORIGIN"
  | "ALL_SAME_CURRENT_COUNTRY";

export interface FeedTargetFields {
  targetMode: FeedTargetMode;
  targetCommunityIds?: string[];
}

/**
 * Maps the reusable model onto the feed composer contract. The feed's
 * SINGLE_COMMUNITY is the same concept as PRIMARY_COMMUNITY (the post's own
 * `communityId`); dynamic modes carry no id list — the backend captures the
 * author's origin/current country at publish time.
 */
export function toFeedTargetFields(
  targeting: CommunityTargeting,
): FeedTargetFields {
  switch (targeting.mode) {
    case "PRIMARY_COMMUNITY":
      return { targetMode: "SINGLE_COMMUNITY" };
    case "SELECTED_COMMUNITIES":
      return {
        targetMode: "SELECTED_COMMUNITIES",
        targetCommunityIds: dedupeIds(targeting.communityIds),
      };
    case "ALL_SAME_ORIGIN":
      return { targetMode: "ALL_SAME_ORIGIN" };
    case "ALL_SAME_CURRENT_COUNTRY":
      return { targetMode: "ALL_SAME_CURRENT_COUNTRY" };
  }
}

/** Inverse of {@link toFeedTargetFields} for edit forms — restores the model
 *  from persisted feed fields (dynamic modes keep the country references the
 *  backend snapshotted on the post, passed in by the caller). */
export function fromFeedTargetFields(fields: {
  targetMode: FeedTargetMode;
  communityId: string;
  targetCommunityIds?: string[] | null;
  originCountryId?: string | null;
  destinationCountryId?: string | null;
}): CommunityTargeting | null {
  switch (fields.targetMode) {
    case "SINGLE_COMMUNITY":
      return primaryCommunityTargeting(fields.communityId);
    case "SELECTED_COMMUNITIES":
      return fields.targetCommunityIds?.length
        ? selectedCommunitiesTargeting(fields.targetCommunityIds)
        : null;
    case "ALL_SAME_ORIGIN":
      return fields.originCountryId
        ? allSameOriginTargeting(fields.originCountryId)
        : null;
    case "ALL_SAME_CURRENT_COUNTRY":
      return fields.destinationCountryId
        ? allSameCurrentCountryTargeting(fields.destinationCountryId)
        : null;
  }
}

// ---- validation ----

export interface TargetingValidationOptions {
  /** Hard client-side cap on SELECTED_COMMUNITIES picks — the backend still
   *  enforces its own quota; this is UX feedback only. */
  maxSelections?: number;
}

/** Returns a user-facing error string, or null when the model is submittable. */
export function validateTargeting(
  targeting: CommunityTargeting | null | undefined,
  options: TargetingValidationOptions = {},
): string | null {
  if (!targeting) return "Choose where this should be shared.";
  switch (targeting.mode) {
    case "PRIMARY_COMMUNITY":
      return targeting.communityId ? null : "Choose a community.";
    case "ALL_SAME_ORIGIN":
      return targeting.originCountryId
        ? null
        : "Your origin country is not set.";
    case "ALL_SAME_CURRENT_COUNTRY":
      return targeting.destinationCountryId
        ? null
        : "Your current country is not set.";
    case "SELECTED_COMMUNITIES": {
      const ids = targeting.communityIds;
      if (ids.length === 0) {
        return "Choose at least one community.";
      }
      if (dedupeIds(ids).length !== ids.length) {
        return "The same community is selected more than once.";
      }
      if (options.maxSelections != null && ids.length > options.maxSelections) {
        return `You can select up to ${options.maxSelections} communities.`;
      }
      return null;
    }
  }
}

/** Default copy for the four audience modes — features can override labels
 *  per mode through the selector's `labels` prop. */
export const DEFAULT_AUDIENCE_COPY: Record<
  CommunityTargetingMode,
  { label: string; description: string }
> = {
  PRIMARY_COMMUNITY: {
    label: "Current community",
    description: "Share only with your current community.",
  },
  SELECTED_COMMUNITIES: {
    label: "Selected communities",
    description: "Choose the communities where this should be available.",
  },
  ALL_SAME_ORIGIN: {
    label: "All communities sharing my origin",
    description: "Reach communities that share your country of origin.",
  },
  ALL_SAME_CURRENT_COUNTRY: {
    label: "All communities in my current country",
    description:
      "Reach communities located in your current country of residence.",
  },
};
