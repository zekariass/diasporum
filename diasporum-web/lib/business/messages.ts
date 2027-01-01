/** What to say for the API's error codes on the business dashboard. */
const MESSAGES: Readonly<Record<string, string>> = {
  SELLER_PERMISSION_REQUIRED: "Your role in this business doesn't allow this. Ask an owner or administrator.",
  ACTIVE_PROFILE_REQUIRED: "Finish your profile in the Diasporum app first, then come back here.",
  SHOP_NOT_FOUND: "You no longer have access to this shop.",
  SELLER_ORDER_NOT_FOUND: "This order could not be found.",
  SELLER_ORDER_NOT_ACCEPTABLE: "This order was already accepted or cancelled.",
  SELLER_ORDER_NOT_PROCESSABLE: "This order has moved on already. Reload the page to see where it is.",
  SELLER_ORDER_NOT_CANCELLABLE: "This order can't be cancelled any more. Part of it may have been sent already.",
  SELLER_ORDER_NOT_SHIPPABLE: "This order can't be sent any more. It may be cancelled or fully refunded.",
  SHIPMENT_EXCEEDS_UNSHIPPED: "Part of this order was sent already. Reload the page and try again.",
  CARRIER_NAME_REQUIRED: "Say who delivers the parcel.",
  CATEGORY_REQUIRED: "Choose a category.",
  CATEGORY_INACTIVE: "This category is no longer used. Choose another.",
  PRODUCT_NAME_REQUIRED: "Give the product a name of up to 240 characters.",
  DESCRIPTION_TOO_LONG: "The description is too long.",
  BRAND_TOO_LONG: "The brand name is too long.",
  INVALID_PRICE_AMOUNT: "The price before the offer must be higher than the price.",
  AMOUNT_PRECISION_NOT_SUPPORTED: "This currency only takes rounder amounts. Round the price and try again.",
  SKU_ALREADY_USED: "Another product in your shop already uses that stock code.",
  INVALID_ATTRIBUTE_OPTION: "One of the details isn't a valid choice. Check them and try again.",
  INVALID_ATTRIBUTE_NUMBER: "One of the details must be a number.",
  MARKET_NOT_AVAILABLE: "The shop's country isn't open for selling yet.",
  PRODUCT_NOT_PUBLISHABLE: "Something is still missing before this can go on sale.",
  PRODUCT_NOT_PAUSABLE: "This product isn't on sale, so it can't be paused.",
  PRODUCT_REMOVED: "This product was removed by Diasporum and can't be changed.",
  PRODUCT_NOT_FOUND: "This product could not be found.",
  STOCK_BELOW_RESERVED: "Some of this stock is set aside for orders, so it can't go that low.",
  INVENTORY_LOCATION_REQUIRED: "Your shop has no stock location yet. Add one in the app.",
  MEDIA_STORAGE_DISABLED: "Photos can't be uploaded right now. Try again later.",
  ORDER_NOT_PAID: "The payment for this order hasn't arrived yet, so it can't be refunded.",
  INSUFFICIENT_STOCK: "There isn't that much stock to take off. Reload the page and try again.",
  INVALID_ATTRIBUTE_DATE: "One of the details must be a date.",
  ATTRIBUTE_TOO_LONG: "One of the details is too long.",
  RATE_LIMITED: "That was a lot of changes at once. Wait a minute and try again.",
  VALIDATION_FAILED: "Some of the details weren't accepted. Check them and try again.",
  API_UNREACHABLE: "Diasporum can't be reached right now. Try again shortly.",
};

/** Words for an API error. The backend's own message is often just the code, so that is never shown alone. */
export function problemText({ code }: { code: string }): string {
  return MESSAGES[code] ?? `That didn't work. Try again, and contact Diasporum if it keeps happening (${code}).`;
}
