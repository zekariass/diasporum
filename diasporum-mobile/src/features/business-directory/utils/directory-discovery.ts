/**
 * Discovery filter state for the directory home: what the person chose
 * (category, audience, trust, status, rating, city, location + radius, sort)
 * and how it maps to the discovery API.
 */
import type { DiscoveryFilters } from "../types/directory-types";

export interface DiscoveryOrigin {
  latitude: number;
  longitude: number;
  /** "device" = expo-location fix, "manual" = typed coordinates. */
  source: "device" | "manual";
}

export type DiscoverySort = "newest" | "distance" | "relevant";

export interface DiscoveryFilterState {
  categoryId: string | null;
  communityOnly: boolean;
  verifiedOnly: boolean;
  sponsoredOnly: boolean;
  /** null = any rating; otherwise a minimum average (4.5 / 4.0 / 3.5). */
  minRating: number | null;
  /** null = any status, true = open now, false = closed now. */
  openNow: boolean | null;
  city: string;
  sort: DiscoverySort;
  origin: DiscoveryOrigin | null;
  /** Search radius around the origin; null = any distance. */
  radiusKm: number | null;
}

export const EMPTY_DISCOVERY: DiscoveryFilterState = {
  categoryId: null,
  communityOnly: false,
  verifiedOnly: false,
  sponsoredOnly: false,
  minRating: null,
  openNow: null,
  city: "",
  sort: "relevant",
  origin: null,
  radiusKm: null,
};

/**
 * Distance stops shown on the filter sheet slider: "Near me" (2 km), then
 * fixed radii, "Any" = null. Backend accepts radiusMeters 1–100000.
 */
export const NEAR_ME_KM = 2;
export const RADIUS_OPTIONS_KM = [NEAR_ME_KM, 5, 10, 25] as const;

/** Minimum-rating options shown as chips (null = any rating). */
export const RATING_OPTIONS = [null, 4.5, 4.0, 3.5] as const;

export function radiusLabel(km: number | null): string {
  if (km === null) return "Any";
  return km === NEAR_ME_KM ? "Near me" : `${km} km`;
}

export function sortLabel(sort: DiscoverySort): string {
  return sort === "distance"
    ? "Nearest"
    : sort === "newest"
      ? "Newest"
      : "Most relevant";
}

/** Filters that narrow the results (sort order is not counted). */
export function activeFilterCount(state: DiscoveryFilterState): number {
  let count = 0;
  if (state.categoryId) count += 1;
  if (state.communityOnly) count += 1;
  if (state.verifiedOnly) count += 1;
  if (state.sponsoredOnly) count += 1;
  if (state.minRating != null) count += 1;
  if (state.openNow != null) count += 1;
  if (state.city.trim()) count += 1;
  if (state.origin && state.radiusKm) count += 1;
  return count;
}

export function toDiscoveryFilters(
  state: DiscoveryFilterState,
  context: { countryId?: string; activeCommunityId?: string; search?: string },
): DiscoveryFilters {
  const origin = state.origin;
  const radius =
    origin && state.radiusKm
      ? Math.min(100000, Math.max(1, Math.round(state.radiusKm * 1000)))
      : undefined;
  return {
    countryId: context.countryId,
    communityId: state.communityOnly ? context.activeCommunityId : undefined,
    categoryId: state.categoryId ?? undefined,
    city: state.city.trim() || undefined,
    search: context.search?.trim() || undefined,
    verifiedOnly: state.verifiedOnly || undefined,
    sponsoredOnly: state.sponsoredOnly || undefined,
    minRating: state.minRating ?? undefined,
    openNow: state.openNow ?? undefined,
    latitude: origin?.latitude,
    longitude: origin?.longitude,
    radiusMeters: radius,
    // Distance sorting needs an origin; never send an invalid combination.
    sort: state.sort === "distance" ? (origin ? "distance" : "relevant") : state.sort,
  };
}

export function describeOrigin(origin: DiscoveryOrigin): string {
  return origin.source === "device"
    ? "Your current location"
    : `${origin.latitude.toFixed(4)}, ${origin.longitude.toFixed(4)}`;
}
