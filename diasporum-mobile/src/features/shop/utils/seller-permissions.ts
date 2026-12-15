/**
 * What the acting member may do on a shop. The backend sends the role's `capabilities` with the
 * shop (SellerShop / SellerShopDetail). Price changes and discount codes need SHOP_ADMIN — held by
 * individual sellers and business OWNER/ADMINISTRATOR, not by EDITOR or LISTING_MANAGER.
 *
 * This only hides controls; the backend still enforces it (SELLER_PERMISSION_REQUIRED). When the
 * capabilities are unknown the controls stay available and the friendly error covers a refusal.
 */
export const SHOP_ADMIN = "SHOP_ADMIN";

export function canManagePricing(capabilities: readonly string[] | null | undefined): boolean {
  return capabilities ? capabilities.includes(SHOP_ADMIN) : true;
}

export const NO_PRICE_OR_DISCOUNT_ROLE_NOTE =
  "Your role on this shop can't set prices or create discount codes. Ask a shop admin (the owner or an administrator) to do that.";
