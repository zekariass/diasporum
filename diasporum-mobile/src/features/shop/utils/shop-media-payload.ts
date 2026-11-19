/**
 * PUT /seller/shops/{id}/media replaces ALL shop media (logo, cover and
 * gallery are rewritten from the body). Always send the full current state
 * with only the changed field updated, otherwise unchanged media is deleted.
 */
import type { SellerShopDetail } from "../types/shop-types";

export interface ShopMediaPayload {
  logoMediaId: string | null;
  coverMediaId: string | null;
  galleryMediaIds: string[];
}

export const MAX_SHOP_GALLERY = 8;

export function currentShopMedia(detail: Pick<SellerShopDetail, "logoMediaId" | "coverMediaId" | "gallery">):
    ShopMediaPayload {
  return {
    logoMediaId: detail.logoMediaId ?? null,
    coverMediaId: detail.coverMediaId ?? null,
    galleryMediaIds: [...(detail.gallery ?? [])]
      .sort((a, b) => a.displayOrder - b.displayOrder)
      .map((item) => item.mediaId),
  };
}

export function buildShopMediaPayload(
  detail: Pick<SellerShopDetail, "logoMediaId" | "coverMediaId" | "gallery">,
  patch: Partial<ShopMediaPayload>,
): ShopMediaPayload {
  const current = currentShopMedia(detail);
  return {
    logoMediaId: patch.logoMediaId !== undefined ? patch.logoMediaId : current.logoMediaId,
    coverMediaId: patch.coverMediaId !== undefined ? patch.coverMediaId : current.coverMediaId,
    galleryMediaIds: patch.galleryMediaIds !== undefined
      ? Array.from(new Set(patch.galleryMediaIds))
      : current.galleryMediaIds,
  };
}
