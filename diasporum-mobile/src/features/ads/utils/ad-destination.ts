/**
 * Where tapping a sponsored slot goes.
 *
 * Promoted content opens the in-app listing (the backend only serves it while
 * the viewer can open it). Otherwise the creative's call-to-action URL opens
 * externally — https only, so a creative can never launch other schemes.
 */

import type { AdSlot } from "../types/ads-types";

export type AdDestination =
  | { kind: "route"; href: string }
  | { kind: "external"; url: string }
  | { kind: "none" };

// Spare-bag trips and requests have no in-app screen yet, so those ads fall
// back to the creative's call-to-action URL.
const SOURCE_ROUTES: Record<string, (id: string) => string> = {
  FEED_POST: (id) => `/(app)/posts/${id}`,
  PROPERTY_LISTING: (id) => `/(app)/properties/${id}`,
  VEHICLE_LISTING: (id) => `/(app)/vehicles/${id}`,
  JOB_LISTING: (id) => `/(app)/jobs/${id}`,
  BUSINESS_PROFILE: (id) => `/(app)/businesses/${id}`,
  SHOP_PRODUCT: (id) => `/(app)/shop/product/${id}`,
  SERVICE_LISTING: (id) => `/(app)/services/providers/${id}`,
  EVENT: (id) => `/(app)/events/${id}`,
};

export function isSafeExternalUrl(url: string | null | undefined): url is string {
  if (!url) return false;
  try {
    return new URL(url).protocol === "https:";
  } catch {
    return false;
  }
}

export function adDestination(slot: AdSlot): AdDestination {
  const route = slot.sourceType ? SOURCE_ROUTES[slot.sourceType] : undefined;
  if (route && slot.sourceId) {
    return { kind: "route", href: route(encodeURIComponent(slot.sourceId)) };
  }
  if (isSafeExternalUrl(slot.callToActionUrl)) {
    return { kind: "external", url: slot.callToActionUrl };
  }
  return { kind: "none" };
}

/** Image roles in preference order (`ad_creative_assets.asset_role`). */
const IMAGE_ROLES = ["PRIMARY_IMAGE", "CAROUSEL_IMAGE", "THUMBNAIL"];

/** Best image asset with a resolved URL: by role preference, then display order. */
export function primaryImageUrl(slot: AdSlot): string | null {
  const ranked = slot.assets
    .filter((a) => a.url && IMAGE_ROLES.includes(a.role))
    .sort(
      (a, b) =>
        IMAGE_ROLES.indexOf(a.role) - IMAGE_ROLES.indexOf(b.role) ||
        a.displayOrder - b.displayOrder,
    );
  return ranked[0]?.url ?? null;
}

/** Advertiser logo, if the creative has one. */
export function logoUrl(slot: AdSlot): string | null {
  return slot.assets.find((a) => a.role === "LOGO" && a.url)?.url ?? null;
}
