import "server-only";
import { apiFetch } from "@/lib/api/server";
import type { CommunityView, CountryView, InterestView } from "./types";

/** Active countries for pickers — one page at the max size covers the full list. */
export async function listActiveCountries(): Promise<CountryView[]> {
  const res = await apiFetch<{ items: CountryView[] }>("/taxonomy/countries", {
    query: { active: true, size: 200 },
  });
  return res.items;
}

export interface TargetLabels {
  countries: Map<string, string>;
  communities: Map<string, string>;
  interests: Map<string, string>;
}

/**
 * Resolves targeting ids to display names. Best-effort: anything that fails to resolve is
 * simply absent, and callers fall back to the raw id.
 */
export async function resolveTargetLabels(ids: {
  countryIds: string[];
  communityIds: string[];
  interestIds: string[];
}): Promise<TargetLabels> {
  const unique = (xs: string[]) => [...new Set(xs)];

  const [countries, communities, interests] = await Promise.all([
    Promise.allSettled(unique(ids.countryIds).map((id) => apiFetch<CountryView>(`/taxonomy/countries/${id}`))),
    Promise.allSettled(unique(ids.communityIds).map((id) => apiFetch<CommunityView>(`/taxonomy/communities/${id}`))),
    ids.interestIds.length
      ? apiFetch<{ items: InterestView[] }>("/taxonomy/interests", { query: { size: 200 } }).catch(() => ({ items: [] }))
      : Promise.resolve({ items: [] as InterestView[] }),
  ]);

  const settled = <T extends { id: string }>(results: PromiseSettledResult<T>[], label: (v: T) => string) =>
    new Map(results.flatMap((r) => (r.status === "fulfilled" ? [[r.value.id, label(r.value)] as const] : [])));

  return {
    countries: settled(countries, (c) => c.name),
    communities: settled(communities, (c) => c.name),
    interests: new Map(interests.items.map((i) => [i.id, i.displayName])),
  };
}
