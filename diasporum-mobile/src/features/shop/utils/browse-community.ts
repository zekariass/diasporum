/**
 * The Shop home's community picker, as pure functions. The picker follows the country picker: for the
 * country being shopped in it lists "All communities" plus the communities that live in that country
 * (destination = the country) — the ones the buyer has joined first, home community leading, then the
 * rest of the catalogue, communities with the buyer's own origin first. Picking one filters the grid to
 * shops that target it (`communityId` search param); "All communities" sends no community filter.
 * Discovery only: buyers can always buy from shops outside their communities.
 */
import type { CommunityRef } from "@/features/communities/types/community-targeting.types";

type Ref = Pick<CommunityRef, "id" | "name" | "originCountryId" | "destinationCountryId">;

export interface CommunityChoice {
  id: string;
  name: string;
  /** The buyer's home (default) community. */
  home: boolean;
  /** The buyer is a member (as opposed to a community only found in the catalogue). */
  joined: boolean;
}

/**
 * The communities to offer for `countryId`: joined ones living there (home first, session order after
 * that), then the catalogue ones living there that the buyer has not joined (those sharing the home
 * community's origin first, otherwise catalogue order).
 */
export function buildCommunityChoices({
  countryId,
  joined,
  catalogue,
  homeId,
}: {
  countryId: string | null | undefined;
  joined: readonly Ref[];
  catalogue: readonly Ref[];
  homeId: string | null | undefined;
}): CommunityChoice[] {
  if (!countryId) return [];
  const here = (c: Ref) => c.destinationCountryId === countryId;
  const byId = new Map<string, CommunityChoice>();
  for (const c of joined) {
    if (here(c) && !byId.has(c.id)) byId.set(c.id, { id: c.id, name: c.name, home: c.id === homeId, joined: true });
  }
  const mine = [...byId.values()];
  const homeOrigin = joined.find((c) => c.id === homeId)?.originCountryId ?? null;
  const others = catalogue
    .filter((c) => here(c) && !byId.has(c.id))
    .map((c) => ({ id: c.id, name: c.name, home: false, joined: false, origin: c.originCountryId ?? null }));
  const seen = new Set<string>();
  const unique = others.filter((c) => (seen.has(c.id) ? false : (seen.add(c.id), true)));
  const sameOrigin = unique.filter((c) => homeOrigin !== null && c.origin === homeOrigin);
  const rest = unique.filter((c) => !(homeOrigin !== null && c.origin === homeOrigin));
  const strip = ({ origin: _origin, ...choice }: (typeof unique)[number]): CommunityChoice => choice;
  return [
    ...mine.filter((c) => c.home),
    ...mine.filter((c) => !c.home),
    ...sameOrigin.map(strip),
    ...rest.map(strip),
  ];
}

/**
 * The selected community id, or null for "All communities". The buyer's saved choice for this country
 * wins while it is still on offer; otherwise the home community, then the one being browsed, then the
 * first community they joined here, then all. A country where they belong to no community starts on all.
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
  if (has(activeId) && choices.some((c) => c.id === activeId && c.joined)) return activeId;
  return choices.find((c) => c.joined)?.id ?? null;
}

/** The `communityId` search param: the selected community, or undefined for "All communities". */
export function communityFilterParam(selectedId: string | null): string | undefined {
  return selectedId ?? undefined;
}
