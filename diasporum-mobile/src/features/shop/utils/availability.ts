/**
 * Why a product can't be bought in the viewer's market (`ProductDetail.marketAvailability.reason`,
 * from CatalogQueryService). Presentation only: the backend decides purchasability.
 */
const REASONS: Record<string, string> = {
  PRODUCT_NOT_PUBLISHED: "This item isn't available right now.",
  NOT_AVAILABLE_IN_MARKET: "This item isn't sold in {place}.",
  NO_PRICE_FOR_MARKET: "This item doesn't have a price for {place} yet.",
  CHECKOUT_UNAVAILABLE_IN_MARKET: "Checkout isn't open in {place} yet.",
  OUT_OF_STOCK: "This item is sold out.",
  // The seller has no verified payout route yet: the shop stays visible, orders can't be taken.
  SELLER_NOT_PAYABLE: "This shop can't take orders yet.",
};

export function unavailableMessage(reason: string | null | undefined, placeName?: string | null): string {
  const text = reason ? REASONS[reason] : undefined;
  if (!text) return "This item can't be bought right now.";
  return text.replace("{place}", () => placeName || "your country");
}

/** True when the shop is visible but its seller can't be paid yet (ProductCard/ShopDetail/availability). */
export function isSellerNotPayable(reason: string | null | undefined): boolean {
  return reason === "SELLER_NOT_PAYABLE";
}

/** Notice for a shop page whose seller can't take orders yet; null when the shop can sell. */
export function shopOrdersNotice(shop: { purchasable?: boolean; unavailableReason?: string | null }): string | null {
  if (shop.purchasable !== false) return null;
  return isSellerNotPayable(shop.unavailableReason) ? REASONS.SELLER_NOT_PAYABLE : null;
}

/** Label for the disabled buy button. */
export function unavailableLabel(reason: string | null | undefined): string {
  return reason === "OUT_OF_STOCK" ? "Sold out" : "Unavailable";
}
