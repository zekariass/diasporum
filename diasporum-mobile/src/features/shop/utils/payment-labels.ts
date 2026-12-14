/**
 * Display labels for payment/payout codes returned by the backend.
 *
 * Presentation only: the backend decides which methods, providers and countries are available.
 * Nothing here filters, hides or enables an option — an unknown code is shown in a readable
 * title-cased form instead of being dropped.
 */

const METHOD_LABELS: Record<string, string> = {
  CARD: "Card",
  APPLE_PAY: "Apple Pay",
  GOOGLE_PAY: "Google Pay",
  BANK_TRANSFER: "Bank transfer",
  MOBILE_MONEY: "Mobile money",
  MPESA: "M-Pesa",
  TELEBIRR: "telebirr",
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
  return (backendCode ? mapCheckoutIssue(backendCode, shopNames) : null) ?? fallback;
}

/** Blocked-payout / ineligible-account reason → seller-facing sentence. */
export function payoutReasonMessage(reason: string | null | undefined): string {
  if (!reason) return "";
  const base = reason.split(":", 1)[0];
  if (base === "PAYOUT_RAIL_NOT_IMPLEMENTED") return "This payout method isn't supported yet.";
  return PAYOUT_REASON_MESSAGES[base] ?? titleCase(base);
}
