/**
 * Shop ↔ community targeting helpers — pure functions behind the seller's
 * community editor and the buyer "My community" discovery filter.
 *
 * Targeting is a discovery filter only: buyers are never blocked from buying
 * outside their own community. A shop lists ≤10 communities with at most one
 * home community, which the acting seller must be an active member of.
 */
import { ApiError } from "@/core/api/api-error";
import type {
  CommunityAccessContext,
  MembershipView,
} from "@/features/communities/types/community-types";
import type { ShopCommunitiesInput, ShopCommunityView } from "../types/shop-types";
import { shopActionErrorMessage, shopReasonMessage } from "./payment-labels";

/** Mirrors ShopCommunityService.MAX_COMMUNITIES. */
export const MAX_SHOP_COMMUNITIES = 10;

export interface ShopCommunityOption {
  communityId: string;
  name: string;
  /** The seller is an ACTIVE member — required to make it the home community. */
  member: boolean;
}

export interface ShopCommunitySelection {
  selectedIds: string[];
  homeId: string | null;
}

const ERROR_MESSAGES: Record<string, string> = {
  TOO_MANY_COMMUNITIES: `A shop can target at most ${MAX_SHOP_COMMUNITIES} communities.`,
  COMMUNITY_NOT_AVAILABLE: "One of these communities is no longer available. Refresh and try again.",
};

/** Community-specific reasons first; the shared shop mapping covers membership, premium, permission and gate codes. */
export function shopCommunityErrorMessage(cause: unknown, fallback = "Try again."): string {
  if (ApiError.isApiError(cause)) {
    const mapped = cause.backendCode ? ERROR_MESSAGES[cause.backendCode] : undefined;
    return mapped ?? shopActionErrorMessage(cause, fallback);
  }
  return fallback;
}

/**
 * The communities a seller can pick from: their own ACTIVE memberships (named
 * from the session's community access contexts or the shop's current list),
 * plus any community the shop already targets that they aren't a member of, so
 * saving never silently drops it. Unnamed memberships are skipped.
 */
export function buildShopCommunityOptions(
  memberships: readonly MembershipView[],
  contexts: readonly CommunityAccessContext[],
  current: readonly ShopCommunityView[],
): ShopCommunityOption[] {
  const options: ShopCommunityOption[] = [];
  const seen = new Set<string>();
  for (const m of memberships) {
    if (m.status !== "ACTIVE" || seen.has(m.communityId)) continue;
    const name = contexts.find((c) => c.communityId === m.communityId)?.communityName
      ?? current.find((c) => c.communityId === m.communityId)?.name;
    if (!name) continue;
    seen.add(m.communityId);
    options.push({ communityId: m.communityId, name, member: true });
  }
  for (const c of current) {
    if (seen.has(c.communityId)) continue;
    seen.add(c.communityId);
    options.push({ communityId: c.communityId, name: c.name, member: false });
  }
  return options;
}

export function initialShopCommunitySelection(current: readonly ShopCommunityView[]): ShopCommunitySelection {
  return {
    selectedIds: current.map((c) => c.communityId),
    homeId: current.find((c) => c.home)?.communityId ?? null,
  };
}

/** Adds or removes a community; removing the home community also clears home. Capped at the max. */
export function toggleShopCommunity(
  selection: ShopCommunitySelection,
  communityId: string,
): ShopCommunitySelection {
  if (selection.selectedIds.includes(communityId)) {
    return {
      selectedIds: selection.selectedIds.filter((id) => id !== communityId),
      homeId: selection.homeId === communityId ? null : selection.homeId,
    };
  }
  if (selection.selectedIds.length >= MAX_SHOP_COMMUNITIES) return selection;
  return { ...selection, selectedIds: [...selection.selectedIds, communityId] };
}

/** Marks a community as home (selecting it if needed); marking the current home again clears it. */
export function setShopHomeCommunity(
  selection: ShopCommunitySelection,
  communityId: string,
): ShopCommunitySelection {
  if (selection.homeId === communityId) return { ...selection, homeId: null };
  const selected = selection.selectedIds.includes(communityId);
  if (!selected && selection.selectedIds.length >= MAX_SHOP_COMMUNITIES) return selection;
  return {
    selectedIds: selected ? selection.selectedIds : [...selection.selectedIds, communityId],
    homeId: communityId,
  };
}

/** PUT body: unique ids (home included), and the home id only when it is selected. */
export function buildShopCommunitiesPayload(selection: ShopCommunitySelection): ShopCommunitiesInput {
  const ids = [...new Set(selection.selectedIds.filter(Boolean))];
  const home = selection.homeId && ids.includes(selection.homeId) ? selection.homeId : null;
  return { communityIds: ids, homeCommunityId: home };
}

/**
 * Client-side pre-check mirroring the backend rules; returns the backend error
 * code it would raise, or null when the payload is acceptable.
 */
export function validateShopCommunities(
  payload: ShopCommunitiesInput,
  options: readonly ShopCommunityOption[],
): "TOO_MANY_COMMUNITIES" | "HOME_COMMUNITY_MEMBERSHIP_REQUIRED" | null {
  if (payload.communityIds.length > MAX_SHOP_COMMUNITIES) return "TOO_MANY_COMMUNITIES";
  if (payload.homeCommunityId
      && !options.some((o) => o.communityId === payload.homeCommunityId && o.member)) {
    return "HOME_COMMUNITY_MEMBERSHIP_REQUIRED";
  }
  return null;
}

export function shopCommunityValidationMessage(code: string): string {
  return ERROR_MESSAGES[code] ?? shopReasonMessage(code) ?? "Check your selection and try again.";
}

export function sameShopCommunitySelection(a: ShopCommunitySelection, b: ShopCommunitySelection): boolean {
  if (a.homeId !== b.homeId || a.selectedIds.length !== b.selectedIds.length) return false;
  const set = new Set(a.selectedIds);
  return b.selectedIds.every((id) => set.has(id));
}

/** The `communityId` search param for the buyer "My community" toggle (undefined = no filter). */
export function communitySearchFilter(
  enabled: boolean,
  activeCommunityId: string | null | undefined,
): string | undefined {
  return enabled && activeCommunityId ? activeCommunityId : undefined;
}
