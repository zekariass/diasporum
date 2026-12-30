/** `TaxonomyApi` reference views — `GET /taxonomy/...`. */

export interface CountryView {
  id: string;
  name: string;
  iso2: string;
  iso3: string;
  demonym: string | null;
  flagEmoji: string | null;
  active: boolean;
}

export interface CommunityView {
  id: string;
  name: string;
  slug: string;
  originCountryId: string;
  destinationCountryId: string;
  description: string | null;
  active: boolean;
}

export interface InterestView {
  id: string;
  interestKey: string;
  displayName: string;
  categoryKey: string;
  active: boolean;
  sortOrder: number;
}

/** `category_module` enum: where a country category can be used. */
export const CATEGORY_MODULES = ["FEED", "EVENT", "COMMUNITY_HELP"] as const;
export type CategoryModule = (typeof CATEGORY_MODULES)[number];

/** Colour tokens the apps can render (`TaxonomyAdminService.COLOR_TOKENS`). */
export const COLOR_TOKENS = [
  "slate", "blue", "green", "amber", "rose", "violet", "teal",
  "orange", "indigo", "pink", "cyan", "lime", "red", "purple",
] as const;

/** `TaxonomyAdminService.CategoryAdminView` — `GET /admin/taxonomy/categories?countryId=`. */
export interface CategoryAdminView {
  id: string;
  countryId: string;
  name: string;
  slug: string;
  description: string | null;
  colorToken: string;
  iconKey: string | null;
  sortOrder: number;
  active: boolean;
  /** UPPER_SNAKE_CASE, immutable once set; null for categories created without one. */
  categoryCode: string | null;
  modules: string[];
}

/** `POST /admin/taxonomy/categories`. */
export interface CreateCategoryBody {
  countryId: string;
  name: string;
  slug: string;
  description: string | null;
  colorToken: string;
  iconKey: string | null;
  sortOrder: number;
  modules: CategoryModule[];
  categoryCode: string | null;
}

/** `PATCH /admin/taxonomy/categories/{id}`: absent or null fields are left unchanged. */
export interface UpdateCategoryBody {
  name?: string;
  slug?: string;
  description?: string;
  colorToken?: string;
  iconKey?: string;
  sortOrder?: number;
  modules?: CategoryModule[];
}

/** Paged taxonomy list (`GET /taxonomy/communities`). */
export interface TaxonomyPage<T> {
  items: T[];
  total: number;
  page: number;
  size: number;
}
