import "server-only";
import { apiFetch } from "@/lib/api/server";
import type {
  CategoryAdminView,
  CommunityView,
  CountryView,
  CreateCategoryBody,
  InterestView,
  TaxonomyPage,
  UpdateCategoryBody,
} from "./types";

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

/** Communities, active and inactive, matching a name/slug search and/or a destination country. */
export function searchCommunities(filter: {
  search?: string | null;
  destinationCountryId?: string | null;
  page?: number;
  size?: number;
}): Promise<TaxonomyPage<CommunityView>> {
  return apiFetch<TaxonomyPage<CommunityView>>("/taxonomy/communities", {
    query: {
      search: filter.search || undefined,
      destinationCountryId: filter.destinationCountryId || undefined,
      page: filter.page ?? 0,
      size: filter.size ?? 50,
    },
  });
}

export function getCommunity(id: string): Promise<CommunityView> {
  return apiFetch<CommunityView>(`/taxonomy/communities/${encodeURIComponent(id)}`);
}

/*
 * `TaxonomyAdminController` — `/admin/taxonomy/categories`: a country's practical categories
 * (feed, event and community-help). PLATFORM_ADMIN is enforced by the backend; changes are audited.
 */

/** Every category of a country, inactive ones included, by sort order then name. */
export function getCountryCategories(countryId: string): Promise<CategoryAdminView[]> {
  return apiFetch<CategoryAdminView[]>("/admin/taxonomy/categories", { query: { countryId } });
}

export function createCountryCategory(body: CreateCategoryBody): Promise<CategoryAdminView> {
  return apiFetch<CategoryAdminView>("/admin/taxonomy/categories", { method: "POST", body });
}

/** Updates presentation fields and modules; the category code can't change. */
export function updateCountryCategory(id: string, body: UpdateCategoryBody): Promise<CategoryAdminView> {
  return apiFetch<CategoryAdminView>(`/admin/taxonomy/categories/${encodeURIComponent(id)}`, { method: "PATCH", body });
}

/** Switches a category on or off; inactive categories disappear from the apps' pickers. */
export function setCountryCategoryActive(id: string, active: boolean): Promise<CategoryAdminView> {
  return apiFetch<CategoryAdminView>(`/admin/taxonomy/categories/${encodeURIComponent(id)}/active`, {
    method: "POST",
    body: { active },
  });
}
