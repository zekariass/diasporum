/**
 * Re-review after edits. Editing material content of a live product or active shop sends it back
 * to PENDING_REVIEW: hidden from buyers until a moderator approves it again. These helpers mirror
 * the backend's notion of "material" (ProductService / SellerService) so the seller is warned
 * before saving and sees the outcome afterwards. They only drive copy — the response decides status.
 */
import type { SellerProduct, SellerShopDetail } from "../types/shop-types";

export const REVIEW_NOTE = "Changes are being reviewed. The listing is hidden until approved.";

export const SHOP_REVIEW_NOTE = "Changes are being reviewed. The shop is hidden until approved.";

export const PRODUCT_EDIT_WARNING =
  "Changing the name, description, photos, category or other listing details sends it back for review. It stays hidden from buyers until it's approved.";

export const SHOP_EDIT_WARNING =
  "Changing the shop name, description or photos sends your shop back for review. It stays hidden from buyers until it's approved.";

/** Products buyers can currently see. */
export function isLiveProduct(status: string | null | undefined): boolean {
  return status === "PUBLISHED" || status === "OUT_OF_STOCK";
}

export function isLiveShop(status: string | null | undefined): boolean {
  return status === "ACTIVE";
}

export function isPendingReview(status: string | null | undefined): boolean {
  return status === "PENDING_REVIEW";
}

const norm = (value: string | null | undefined) => (value ?? "").trim();

const attributeMap = (attributes: Record<string, unknown> | null | undefined) =>
  Object.fromEntries(Object.entries(attributes ?? {})
    .filter(([, v]) => v != null && String(v).trim() !== "")
    .map(([k, v]) => [k, String(v).trim()]));

function sameAttributes(a: Record<string, string>, b: Record<string, string>): boolean {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((k) => a[k] === b[k]);
}

export interface ProductContentDraft {
  name: string;
  description: string | null;
  brand: string | null;
  condition: string | null;
  categoryId: string;
  attributes: Record<string, string>;
  tags: string[];
  /** Photo ids in display order. */
  mediaIds: string[];
}

/** True when saving `draft` over `product` changes content the backend sends back for review. */
export function isMaterialProductEdit(product: SellerProduct, draft: ProductContentDraft): boolean {
  const photos = [...product.media].sort((a, b) => a.displayOrder - b.displayOrder).map((m) => m.mediaId);
  return product.categoryId !== draft.categoryId
    || norm(product.name) !== norm(draft.name)
    || norm(product.description) !== norm(draft.description)
    || norm(product.brand) !== norm(draft.brand)
    || (product.condition ?? "") !== (draft.condition ?? "")
    || !sameAttributes(attributeMap(product.attributes), attributeMap(draft.attributes))
    || product.tags.map((t) => t.toLowerCase()).join("\n") !== draft.tags.map((t) => t.toLowerCase()).join("\n")
    || photos.join("\n") !== draft.mediaIds.join("\n");
}

/** True when a new name or description would send a live shop back for review. */
export function isMaterialShopTextEdit(
  shop: SellerShopDetail["shop"],
  name: string,
  description: string,
): boolean {
  return norm(shop.name) !== norm(name) || norm(shop.description) !== norm(description);
}
