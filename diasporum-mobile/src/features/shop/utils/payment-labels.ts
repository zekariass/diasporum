/**
 * Display labels for payment/payout codes returned by the backend.
 *
 * Presentation only: the backend decides which methods, providers and countries are available.
 * Nothing here filters, hides or enables an option — an unknown code is shown in a readable
 * title-cased form instead of being dropped.
 */
import { ApiError } from "@/core/api/api-error";

const METHOD_LABELS: Record<string, string> = {
  CARD: "Card",
  APPLE_PAY: "Apple Pay",
  GOOGLE_PAY: "Google Pay",
  BANK_TRANSFER: "Bank transfer",
  MOBILE_MONEY: "Mobile money",
  MPESA: "M-Pesa",
  TELEBIRR: "telebirr",
  ARIFPAY: "ArifPay (telebirr, CBE Birr or card)",
};

const DESTINATION_LABELS: Record<string, string> = {
  CONNECTED_ACCOUNT: "Payout account",
  BANK_ACCOUNT: "Bank account",
  MOBILE_MONEY: "Mobile money wallet",
};

/**
 * Payment-blocking reasons. Seller-specific ones are templates: the backend does not say which
 * seller is meant, so {seller} is filled from the shops in the quote (see sellerPhrase).
 */
const REASON_MESSAGES: Record<string, string> = {
  NO_COLLECTION_ROUTE: "No payment method is available for this order in your country yet.",
  // The buyer chose (or defaulted to) a country we can't take payments from.
  NO_COLLECTION_ROUTE_FOR_PAYER_COUNTRY: "We can't take payments from that country yet. Choose the country your card is from.",
  CROSS_BORDER_CORRIDOR_NOT_APPROVED: "{seller} can't sell into your country yet.",
  PAYEE_HAS_NO_VERIFIED_PAYOUT_ACCOUNT: "{seller} hasn't finished setting up payouts.",
  NO_ELIGIBLE_PAYOUT_ROUTE: "{seller} can't receive payouts for this order.",
  NO_SETTLEMENT_FUNDING_ROUTE: "Payments for this combination of sellers aren't supported yet.",
  PAYEE_PAYOUT_NOT_AVAILABLE: "{seller} can't receive payouts for this order.",
  PAYEE_PAYOUT_COUNTRY_UNKNOWN: "{seller} can't receive payouts for this order.",
};

/** Issues of the form CODE:<shop name> (the colon part is the shop). {shop} is that name. */
const SHOP_ISSUE_MESSAGES: Record<string, string> = {
  SHIPPING_UNAVAILABLE: "{shop} doesn't deliver to this address.",
  SHIPPING_PROVIDER_UNAVAILABLE: "Delivery prices from {shop} are temporarily unavailable. Try again shortly.",
  SHIPPING_RATES_UNAVAILABLE: "Couldn't get delivery rates from {shop} for this address.",
  SHOP_SHIPPING_PROFILE_REQUIRED: "{shop} hasn't finished setting up delivery yet.",
  // The seller's account is suspended or closed; the backend sends the bare code (no shop name).
  SELLER_UNAVAILABLE: "{shop} isn't taking orders right now.",
  // The seller has no verified payout route yet. The shop stays visible but its items can't be bought.
  SELLER_NOT_PAYABLE: "{shop} can't take orders yet. Remove its items from your cart to continue.",
  // A total in a three-decimal currency that isn't a multiple of 0.010 can't be charged.
  AMOUNT_PRECISION_NOT_SUPPORTED: "The total from {shop} can't be charged in this currency yet. Remove its items, or ask the seller to adjust their prices.",
};

/** Cart-line issues of the form CODE:<product name>. {item} is that name. */
const ITEM_ISSUE_MESSAGES: Record<string, string> = {
  PRODUCT_UNAVAILABLE: "{item} is no longer available.",
  NOT_AVAILABLE_IN_MARKET: "{item} isn't sold in your country.",
  PRICE_UNAVAILABLE: "{item} has no price in your currency yet.",
  OUT_OF_STOCK: "{item} is out of stock.",
  INSUFFICIENT_STOCK: "There isn't enough stock of {item} for your quantity.",
};

/** Whole-request failures from the quote endpoint. */
const REQUEST_MESSAGES: Record<string, string> = {
  INVALID_PHONE: "That phone number isn't valid. Use the international format, e.g. +44 7700 900123.",
  RECIPIENT_NAME_REQUIRED: "Add the recipient's name to price your order.",
  CHECKOUT_UNAVAILABLE_IN_MARKET: "Checkout isn't open in this country yet.",
  SHIPPING_UNAVAILABLE_IN_MARKET: "Delivery isn't available in this country yet.",
  CART_EMPTY: "Your cart is empty.",
  CANNOT_BUY_OWN_PRODUCT: "You can't buy from your own shop.",
  INVALID_PAYER_COUNTRY: "That country isn't valid. Choose where you're paying from again.",
  CHECKOUT_PAYER_COUNTRY_CHANGED: "The country you're paying from changed, so your payment options were refreshed. Check them and pay again.",
  // Place-order refusals: the code's limit was reached since the quote (unpaid orders count too).
  DISCOUNT_EXHAUSTED: "This discount code has run out. Go back and check out without it.",
  DISCOUNT_ALREADY_USED: "You've already used this discount code on another order, paid or awaiting payment. Go back and check out without it.",
};

/**
 * Reasons from shop actions outside the quote (add to cart, reviews, addresses, seller edits, the
 * community gate): 403/409 responses whose ApiError `code` is the reason. These win over the
 * checkout wording above, which is phrased for a whole order ("An item in your order…").
 */
const ACTION_MESSAGES: Record<string, string> = {
  PRODUCT_UNAVAILABLE: "This item is no longer available.",
  SELLER_UNAVAILABLE: "This seller isn't taking orders right now.",
  SELLER_NOT_PAYABLE: "This shop can't take orders yet.",
  NOT_AVAILABLE_IN_MARKET: "This item isn't sold in your country.",
  PRICE_UNAVAILABLE: "This item has no price in your currency yet.",
  OUT_OF_STOCK: "This item is out of stock.",
  INSUFFICIENT_STOCK: "There isn't enough stock for that quantity.",
  CANNOT_BUY_OWN_PRODUCT: "You can't buy from your own shop.",
  CANNOT_REVIEW_OWN_SHOP: "You can't review your own shop or its products.",
  ADDRESS_MANAGED_BY_SHOP: "This address is used by one of your shops for dispatch, so it can't be changed here. Edit it in the shop's shipping settings.",
  NOT_A_MEMBER: "You need to be an active member of a community before you can list your shop in it.",
  HOME_COMMUNITY_MEMBERSHIP_REQUIRED: "Your home community must be one you're an active member of.",
  PREMIUM_REQUIRED: "Listing your shop in communities beyond your own needs Premium.",
  SELLER_PERMISSION_REQUIRED: "Your role on this shop doesn't allow this. Setting prices and discount codes needs a shop admin.",
  COMMUNITY_MODULE_NOT_AVAILABLE: "The shop isn't available in this community.",
  // Order lifecycle: buyer cancel past the ship-by date, seller cancelling a shipment, label purchase.
  SELLER_ORDER_NOT_FOUND: "This order could not be found.",
  SELLER_ORDER_NOT_CANCELLABLE: "This order can't be cancelled right now. It may already have shipped, been cancelled, or the seller's ship-by date hasn't passed yet.",
  NOTHING_TO_CANCEL: "There's nothing left to cancel on this order — everything has already shipped or been cancelled.",
  LABEL_VOID_REQUIRED: "This shipment has a shipping label. Void the label first, then cancel the shipment.",
  SHIPMENT_NOT_CANCELLABLE: "This shipment can't be cancelled any more. Only shipments that haven't been handed to a carrier can be.",
  LABEL_PURCHASE_IN_PROGRESS: "A shipping label is being bought for this shipment. Wait a minute and try again.",
  SHIPPING_PROVIDER_UNAVAILABLE: "The shipping provider is temporarily unavailable. Try again shortly.",
  SHIPMENT_CANCELLED: "This shipment was cancelled. Create a new shipment to buy a label.",
  SELLER_ORDER_NOT_SHIPPABLE: "This order can't be shipped any more. It may be cancelled or fully refunded.",
  // Shipping method editor.
  BASE_RATE_REQUIRED: "Set a price for this shipping method. Enter 0 if delivery is free.",
  METHOD_CURRENCY_REQUIRED: "Choose a currency for this shipping method's price.",
  // Amount precision: three-decimal currencies (BHD, JOD, KWD, OMR, TND) only take steps of 0.010.
  AMOUNT_PRECISION_NOT_SUPPORTED: "This currency only takes amounts in steps of 0.010. Round the amount and try again.",
  INVALID_DISCOUNT_VALUE: "That discount amount isn't valid. Check it and try again.",
  // Bank / mobile money payout accounts.
  PAYOUT_DESTINATION_TYPE_INVALID: "Choose whether the payout goes to a bank account or a mobile money wallet.",
  ACCOUNT_HOLDER_NAME_REQUIRED: "Enter the account holder's name, as it appears on the account.",
  BANK_NAME_REQUIRED: "Enter the name of the bank.",
  ACCOUNT_NUMBER_INVALID: "That account number doesn't look right. Use 4 to 34 letters and digits (an IBAN works too).",
  MOBILE_MONEY_NUMBER_INVALID: "That mobile money number doesn't look right. Use the full number with country code, for example +251911234567.",
  PAYOUT_ACCOUNT_LIMIT_REACHED: "You have too many open payout accounts. Remove one you don't use, then try again.",
  PAYOUT_ENCRYPTION_UNAVAILABLE: "We can't store payout details securely right now. Try again later.",
  PAYEE_PAYOUT_COUNTRY_UNKNOWN: "We don't know your payout country yet. Finish verifying your seller account first.",
  MANUAL_PAYOUT_DETAILS_REQUIRED: "Add your bank or mobile money details to set up this payout.",
  PAYOUT_METHOD_NOT_AVAILABLE: "That payout method isn't available for your country and currency.",
};

const TAX_ISSUES = new Set(["TAX_UNAVAILABLE", "TAX_PROVIDER_NOT_CONFIGURED", "TAX_PROVIDER_UNAVAILABLE", "TAX_CALCULATION_FAILED"]);

const PAYOUT_REASON_MESSAGES: Record<string, string> = {
  PAYEE_HAS_NO_VERIFIED_PAYOUT_ACCOUNT: "Add and verify a payout account to receive these earnings.",
  NO_ELIGIBLE_PAYOUT_ROUTE: "Your payout account can't receive this currency. Add an eligible account.",
  NO_SETTLEMENT_FUNDING_ROUTE: "This payout isn't supported yet. Our team has been notified.",
  PAYMENT_HAS_NO_COLLECTION_ROUTE: "This payout needs review by our team.",
  ACCOUNT_PENDING_VERIFICATION: "Waiting for verification.",
  ACCOUNT_RESTRICTED: "The provider needs more information.",
  ACCOUNT_SUSPENDED: "Suspended — contact support.",
  ACCOUNT_EXPIRED: "Expired — please reconnect.",
  ACCOUNT_REJECTED: "Rejected by the provider.",
  PROVIDER_UNAVAILABLE: "This provider is temporarily unavailable.",
  // The seller account (or the shop) is under review; payouts resume when it's reinstated.
  SELLER_NOT_ACTIVE: "Payouts are paused while your seller account is under review.",
};

export function titleCase(code: string): string {
  return code
    .toLowerCase()
    .split(/[_\s]+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

export function paymentMethodLabel(code: string): string {
  return METHOD_LABELS[code] ?? titleCase(code);
}

/**
 * What the buyer sees for a refund. A refund that has not reached them yet reads "Being processed"
 * (some providers, like ArifPay, have refunds sent by hand, which can take a few days).
 */
export function refundStatusLabel(status: string): string | undefined {
  switch (status) {
    case "REQUESTED": case "PENDING": return "Being processed";
    case "SUCCEEDED": return "Refunded";
    case "FAILED": case "CANCELLED": return "Not refunded";
    default: return undefined;
  }
}

export function payoutDestinationLabel(code: string): string {
  return DESTINATION_LABELS[code] ?? titleCase(code);
}

/** Who a payment problem is about: the one seller in the order, or the list when the server does not say. */
function sellerPhrase(shopNames: readonly string[]): string {
  if (shopNames.length === 1) return shopNames[0];
  if (shopNames.length > 1) return `One of these sellers (${shopNames.join(", ")})`;
  return "One of these sellers";
}

/** Mapped sentence for a known checkout code, or null when the code is not one we describe. */
function mapCheckoutIssue(issue: string, shopNames: readonly string[]): string | null {
  const colon = issue.indexOf(":");
  const code = colon === -1 ? issue : issue.slice(0, colon);
  const detail = colon === -1 ? "" : issue.slice(colon + 1).trim();

  if (code === "PAYMENT_UNAVAILABLE") {
    // A place-order conflict can carry several reasons: "A,B".
    const reasons = detail.split(",").map((r) => r.trim()).filter(Boolean);
    const known = reasons.find((r) => REASON_MESSAGES[r]);
    return known
      ? REASON_MESSAGES[known].replace("{seller}", () => sellerPhrase(shopNames))
      : "Payment isn't available for this order yet.";
  }
  if (REQUEST_MESSAGES[code]) return REQUEST_MESSAGES[code];
  if (SHOP_ISSUE_MESSAGES[code]) {
    return SHOP_ISSUE_MESSAGES[code].replace("{shop}", () => detail || "This seller");
  }
  if (ITEM_ISSUE_MESSAGES[code]) {
    return ITEM_ISSUE_MESSAGES[code].replace("{item}", () => (detail ? `“${detail}”` : "An item in your order"));
  }
  if (TAX_ISSUES.has(code)) return "Tax couldn't be worked out for this order right now. Try again shortly.";
  return null;
}

/**
 * Quote blocking issue → buyer-facing sentence. Issues look like "CODE" or "CODE:<detail>" where the
 * detail is a shop name (shipping), a product name (stock) or a payment reason. `shopNames` are the
 * shops in the quote, used when the server cannot say which seller a payment problem concerns.
 */
export function checkoutIssueMessage(issue: string, shopNames: readonly string[] = []): string {
  const mapped = mapCheckoutIssue(issue, shopNames);
  if (mapped) return mapped;
  const colon = issue.indexOf(":");
  const code = colon === -1 ? issue : issue.slice(0, colon);
  // Never show a raw machine code: title-case it and keep the detail (shop/product) in brackets.
  if (/^[A-Z][A-Z0-9_]+$/.test(code)) {
    const detail = colon === -1 ? "" : issue.slice(colon + 1).trim();
    return titleCase(code) + (detail ? ` (${detail})` : "");
  }
  return issue;
}

/** Message for a failed quote/place request: a described checkout code, else the caller's fallback. */
export function checkoutErrorMessage(
  backendCode: string | null | undefined,
  fallback: string,
  shopNames: readonly string[] = [],
): string {
  if (!backendCode) return fallback;
  return mapCheckoutIssue(backendCode, shopNames) ?? ACTION_MESSAGES[backendCode] ?? fallback;
}

/** Seller-facing sentence for a known blocked-payout / ineligible-account reason, or null. */
export function knownPayoutReasonMessage(reason: string | null | undefined): string | null {
  if (!reason) return null;
  const base = reason.split(":", 1)[0];
  if (base === "PAYOUT_RAIL_NOT_IMPLEMENTED") return "This payout method isn't supported yet.";
  return PAYOUT_REASON_MESSAGES[base] ?? null;
}

/** Blocked-payout / ineligible-account reason → seller-facing sentence. */
export function payoutReasonMessage(reason: string | null | undefined): string {
  if (!reason) return "";
  const base = reason.split(":", 1)[0];
  if (base === "PAYOUT_RAIL_NOT_IMPLEMENTED") return "This payout method isn't supported yet.";
  return PAYOUT_REASON_MESSAGES[base] ?? titleCase(base);
}

/** The Shop module is switched off for the viewer's active community (403 on browsing and buying routes). */
export function isShopModuleUnavailable(cause: unknown): boolean {
  return ApiError.isApiError(cause) && cause.backendCode === "COMMUNITY_MODULE_NOT_AVAILABLE";
}

/** Friendly sentence for a known shop reason code, or null. */
export function shopReasonMessage(code: string | null | undefined): string | null {
  return code ? (ACTION_MESSAGES[code] ?? mapCheckoutIssue(code, [])) : null;
}

/**
 * Message for a failed shop action: a described reason code, else the API client's safe message,
 * else the caller's fallback. Never shows a raw machine code.
 */
export function shopActionErrorMessage(cause: unknown, fallback: string): string {
  if (!ApiError.isApiError(cause)) return fallback;
  return shopReasonMessage(cause.backendCode) ?? cause.userMessage;
}
