export type VisibilityScope =
  | "COUNTRY"
  | "COMMUNITY"
  | "SELECTED_COMMUNITIES";
export type BusinessStatus = "DRAFT" | "PUBLISHED" | "DELETED";
export type VerificationStatus =
  | "UNVERIFIED"
  | "PENDING"
  | "VERIFIED"
  | "REJECTED"
  | "REVOKED";
export type BusinessMediaRole = "LOGO" | "COVER" | "GALLERY";

export interface BusinessCategory {
  id: string;
  countryId: string | null;
  name: string;
  slug: string;
  iconKey: string | null;
  active: boolean;
}

export interface Business {
  id: string;
  countryId: string;
  category: BusinessCategory | null;
  name: string;
  slug: string;
  description: string;
  phone: string | null;
  email: string | null;
  websiteUrl: string | null;
  verificationStatus: VerificationStatus;
  status: BusinessStatus;
  visibilityScope: VisibilityScope;
  communityId: string | null;
  averageRating: number | null;
  reviewCount: number;
  sponsored: boolean;
  createdAt: string;
  updatedAt: string;
  saved: boolean;
  canManage: boolean;
  businessAccountId: string | null;
  businessAccountName: string | null;
  logoMediaId: string | null;
  coverMediaId: string | null;
  distanceMeters: number | null;
  listingCount: number;
  locationCount: number;
  /** City of the primary active branch (public storefront address), if any. */
  primaryCity: string | null;
  /**
   * Opening status from branch hours in the branch timezone; null when the
   * business publishes no hours. openStatusTime ("HH:mm") is the next
   * boundary — close time when openNow, else the next opening time —
   * openStatusDay days ahead (0 = today).
   */
  openNow: boolean | null;
  openStatusTime: string | null;
  openStatusDay: number | null;
  /** Weekday name of the boundary ("Monday") for next-day+ openings. */
  openStatusWeekday: string | null;
  /** Managers only, on single-profile reads (detail/create/update); null otherwise. */
  selectedCommunityIds?: string[] | null;
}

export interface BusinessAddress {
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  region: string | null;
  postalCode: string | null;
  formattedAddress: string | null;
  latitude: number | null;
  longitude: number | null;
}

export interface OpeningHour {
  dayOfWeek: number;
  openTime: string | null;
  closeTime: string | null;
  closed: boolean;
}

export interface BusinessBranch {
  id: string;
  businessId: string;
  addressId: string;
  locationName: string | null;
  phone: string | null;
  primary: boolean;
  active: boolean;
  timezone: string;
  address: BusinessAddress;
  hours: OpeningHour[];
}

export interface BusinessMedia {
  mediaId: string;
  sortOrder: number;
  role: BusinessMediaRole;
}

export interface BusinessDetail {
  business: Business;
  locations: BusinessBranch[];
  media: BusinessMedia[];
}

export interface Reviewer {
  id: string;
  username: string | null;
  displayName: string | null;
  accountStatus: string;
  profileCompleted: boolean;
  originCountryId: string | null;
  currentCountryId: string | null;
}

export interface BusinessReview {
  id: string;
  businessId: string;
  rating: number;
  body: string | null;
  ownerResponse: string | null;
  ownerRespondedAt: string | null;
  createdAt: string;
  updatedAt: string;
  reviewer: Reviewer | null;
  mine: boolean;
}

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

/** Rating aggregate + per-star counts ("1"–"5") for the distribution bars. */
export interface RatingSummary {
  averageRating: number | null;
  reviewCount: number;
  distribution: Record<string, number>;
}

/**
 * Manager performance metrics for a rolling period plus the previous
 * equal-length period (for trend arrows). `views` is null — the directory
 * records no view events yet; render it as unavailable, never as zero.
 */
export interface BusinessMetrics {
  days: number;
  views: number | null;
  inquiries: number;
  newReviews: number;
  saves: number;
  previousInquiries: number;
  previousNewReviews: number;
  previousSaves: number;
}

/** Discovery page — total matching count powers "N businesses" labels. */
export interface DiscoverPage<T> extends Page<T> {
  totalCount: number;
}

export interface DiscoveryFilters {
  countryId?: string;
  communityId?: string;
  categoryId?: string;
  city?: string;
  search?: string;
  verifiedOnly?: boolean;
  /** TRUE = open-now businesses, FALSE = publishes hours and currently closed. */
  openNow?: boolean;
  sponsoredOnly?: boolean;
  /** Minimum average rating 1–5 (e.g. 4.5). */
  minRating?: number;
  latitude?: number;
  longitude?: number;
  radiusMeters?: number;
  sort?: "newest" | "distance" | "relevant";
}

export interface BusinessRequest {
  countryId?: string;
  businessAccountId?: string;
  categoryId: string;
  name: string;
  description: string;
  phone?: string | null;
  email?: string | null;
  websiteUrl?: string | null;
  visibilityScope: VisibilityScope;
  communityId?: string;
  selectedCommunityIds?: string[];
}

export interface AddressRequest {
  addressLine1?: string | null;
  addressLine2?: string | null;
  city?: string | null;
  region?: string | null;
  postalCode?: string | null;
  formattedAddress?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  clearCoordinates?: boolean;
}

export interface BranchRequest {
  locationName?: string | null;
  phone?: string | null;
  primary?: boolean;
  active?: boolean;
  timezone?: string;
  address?: AddressRequest;
  /** Saved in the same transaction as the branch; omit to leave hours unchanged. */
  hours?: OpeningHour[];
}

export interface SelectedImage {
  uri: string;
  mimeType: string;
  size?: number;
}
