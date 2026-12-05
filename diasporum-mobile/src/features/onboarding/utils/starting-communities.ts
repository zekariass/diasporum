/** Choosing communities to read during onboarding. */
import type { CommunityView } from "@/features/communities/types/community-types";
import { sharesCountry } from "@/features/communities/utils/shared-country";

/** The server accepts at most this many at once. */
export const MAX_STARTING_COMMUNITIES = 10;

type Member = { originCountryId?: string | null; currentCountryId?: string | null } | null | undefined;

/** Shared origin first, then the same country of residence, then the rest. */
export function byRelevance(
  items: readonly CommunityView[],
  originCountryId: string | null | undefined,
  currentCountryId: string | null | undefined,
): CommunityView[] {
  const rank = (c: CommunityView) =>
    c.originCountryId === originCountryId ? 0 : c.destinationCountryId === currentCountryId ? 1 : 2;
  return [...items].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
}

/**
 * Rows to show: without a search, the first {@code limit} sharing a country;
 * with one, every name match. Ticked rows stay listed either way.
 */
export function listedCommunities(
  items: readonly CommunityView[],
  chosen: readonly string[],
  query: string,
  member: Member,
  limit = Number.POSITIVE_INFINITY,
): CommunityView[] {
  const q = query.trim().toLowerCase();
  const matches = items.filter((c) => (q ? c.name.toLowerCase().includes(q) : sharesCountry(c, member)));
  const shown = new Set((q ? matches : matches.slice(0, limit)).map((c) => c.id));
  return items.filter((c) => shown.has(c.id) || chosen.includes(c.id));
}

export function toggleChoice(chosen: readonly string[], id: string): string[] {
  if (chosen.includes(id)) return chosen.filter((c) => c !== id);
  return chosen.length >= MAX_STARTING_COMMUNITIES ? [...chosen] : [...chosen, id];
}
