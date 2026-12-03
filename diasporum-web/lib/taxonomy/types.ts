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
