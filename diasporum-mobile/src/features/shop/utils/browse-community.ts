/**
 * The Shop home's community picker, as pure functions: which communities the buyer can pick from and
 * which one is selected. The picker lists "All communities" plus the communities the buyer has joined
 * (home community first). Picking one filters the grid to shops that target it (`communityId`
 * search param); "All communities" sends no community filter. Discovery only: buyers can always buy
 * from shops outside their communities.
 */
import type { CommunityRef } from "@/features/communities/types/community-targeting.types";

export interface CommunityChoice {
  id: string;
  name: string;
  /** The buyer's home (default) community. */
  home: boolean;
}

/** Name shown for a community the session knows by id only. */
export const UNNAMED_COMMUNITY = "Your community";

/**
 * Joined communities, home community first (session order after that). The home and active ids are
 * included even when the session carries no name for them, so a default never goes missing.
 */
export function buildCommunityChoices(
  joined: readonly Pick<CommunityRef, "id" | "name">[],
  homeId: string | null | undefined,
  activeId: string | null | undefined,
): CommunityChoice[] {
  const byId = new Map<string, CommunityChoice>();
  for (const c of joined) {
    if (!byId.has(c.id)) byId.set(c.id, { id: c.id, name: c.name, home: c.id === homeId });
  }
  for (const id of [homeId, activeId]) {
    if (id && !byId.has(id)) byId.set(id, { id, name: UNNAMED_COMMUNITY, home: id === homeId });
  }
  const all = [...byId.values()];
  return [...all.filter((c) => c.home), ...all.filter((c) => !c.home)];
}

/**
 * The selected community id, or null for "All communities". The buyer's saved choice wins while it is
 * still one of their communities; otherwise the home community, then the active one, then all.
 */
export function pickCommunity(
  choices: readonly CommunityChoice[],
  saved: string | null,
  allValue: string,
  homeId: string | null | undefined,
  activeId: string | null | undefined,
): string | null {
  if (saved === allValue) return null;
  const has = (id: string | null | undefined): id is string => !!id && choices.some((c) => c.id === id);
  if (has(saved)) return saved;
  if (has(homeId)) return homeId;
  if (has(activeId)) return activeId;
  return null;
}

/** The `communityId` search param: the selected community, or undefined for "All communities". */
export function communityFilterParam(selectedId: string | null): string | undefined {
  return selectedId ?? undefined;
}
