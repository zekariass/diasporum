/** Choosing communities to read during onboarding. */
import type { CommunityView } from "@/features/communities/types/community-types";

/** The server accepts at most this many at once. */
export const MAX_STARTING_COMMUNITIES = 10;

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

export function toggleChoice(chosen: readonly string[], id: string): string[] {
  if (chosen.includes(id)) return chosen.filter((c) => c !== id);
  return chosen.length >= MAX_STARTING_COMMUNITIES ? [...chosen] : [...chosen, id];
}
