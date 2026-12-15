import { ApiError } from "@/core/api/api-error";
import {
  checkoutErrorMessage,
  checkoutIssueMessage,
  isShopModuleUnavailable,
  shopActionErrorMessage,
  shopReasonMessage,
  paymentMethodLabel,
  payoutDestinationLabel,
  payoutReasonMessage,
  titleCase,
} from "@/features/shop/utils/payment-labels";

describe("payment labels", () => {
  it("labels known payment methods and title-cases unknown ones instead of dropping them", () => {
    expect(paymentMethodLabel("CARD")).toBe("Card");
    expect(paymentMethodLabel("APPLE_PAY")).toBe("Apple Pay");
    expect(paymentMethodLabel("SOME_NEW_RAIL")).toBe("Some New Rail");
  });

  it("labels payout destinations", () => {
    expect(payoutDestinationLabel("BANK_ACCOUNT")).toBe("Bank account");
    expect(payoutDestinationLabel("CONNECTED_ACCOUNT")).toBe("Payout account");
  });

  it("turns payment blocking codes into buyer sentences and leaves other issues alone", () => {
    expect(checkoutIssueMessage("PAYMENT_UNAVAILABLE:CROSS_BORDER_CORRIDOR_NOT_APPROVED"))
      .toBe("One of these sellers can't sell into your country yet.");
    expect(checkoutIssueMessage("PAYMENT_UNAVAILABLE:SOMETHING_ELSE"))
      .toBe("Payment isn't available for this order yet.");
    expect(checkoutIssueMessage("OUT_OF_STOCK:Jacket")).toBe("“Jacket” is out of stock.");
  });

  it("names the seller in payment problems when the quote has one shop, or lists them when it has several", () => {
    const issue = "PAYMENT_UNAVAILABLE:CROSS_BORDER_CORRIDOR_NOT_APPROVED";
    expect(checkoutIssueMessage(issue, ["Tsion Crafts"])).toBe("Tsion Crafts can't sell into your country yet.");
    expect(checkoutIssueMessage(issue, ["Tsion Crafts", "Addis Wares"]))
      .toBe("One of these sellers (Tsion Crafts, Addis Wares) can't sell into your country yet.");
    expect(checkoutIssueMessage("PAYMENT_UNAVAILABLE:PAYEE_HAS_NO_VERIFIED_PAYOUT_ACCOUNT", ["Tsion Crafts"]))
      .toBe("Tsion Crafts hasn't finished setting up payouts.");
    // A place-order conflict can carry several comma-separated reasons.
    expect(checkoutIssueMessage("PAYMENT_UNAVAILABLE:SOMETHING_NEW,NO_COLLECTION_ROUTE"))
      .toBe("No payment method is available for this order in your country yet.");
  });

  it("turns shipping, tax and stock codes into sentences that carry the shop or product name", () => {
    expect(checkoutIssueMessage("SHIPPING_UNAVAILABLE:Tsion Crafts")).toBe("Tsion Crafts doesn't deliver to this address.");
    expect(checkoutIssueMessage("SHOP_SHIPPING_PROFILE_REQUIRED:Addis: Wares"))
      .toBe("Addis: Wares hasn't finished setting up delivery yet.");
    expect(checkoutIssueMessage("SHIPPING_RATES_UNAVAILABLE:Tsion Crafts"))
      .toBe("Couldn't get delivery rates from Tsion Crafts for this address.");
    expect(checkoutIssueMessage("INSUFFICIENT_STOCK:Jacket")).toBe("There isn't enough stock of “Jacket” for your quantity.");
    expect(checkoutIssueMessage("TAX_PROVIDER_UNAVAILABLE")).toMatch(/Tax couldn't be worked out/);
  });

  it("never shows a raw machine code, and maps request errors with a fallback", () => {
    expect(checkoutIssueMessage("BRAND_NEW_PROBLEM:Tsion Crafts")).toBe("Brand New Problem (Tsion Crafts)");
    expect(checkoutIssueMessage("Already a sentence.")).toBe("Already a sentence.");
    expect(checkoutErrorMessage("INVALID_PHONE", "fallback")).toMatch(/international format/);
    expect(checkoutErrorMessage("OUT_OF_STOCK:Jacket", "fallback")).toBe("“Jacket” is out of stock.");
    expect(checkoutErrorMessage("SOMETHING_UNKNOWN", "fallback")).toBe("fallback");
    expect(checkoutErrorMessage(undefined, "fallback")).toBe("fallback");
  });

  it("explains blocked payouts and ineligible accounts", () => {
    expect(payoutReasonMessage("PAYEE_HAS_NO_VERIFIED_PAYOUT_ACCOUNT"))
      .toBe("Add and verify a payout account to receive these earnings.");
    expect(payoutReasonMessage("PAYOUT_RAIL_NOT_IMPLEMENTED:CHAPA")).toBe("This payout method isn't supported yet.");
    expect(payoutReasonMessage("ACCOUNT_SUSPENDED")).toBe("Suspended — contact support.");
    expect(payoutReasonMessage(null)).toBe("");
    expect(titleCase("NEW_REASON")).toBe("New Reason");
  });
});

const apiError = (status: number, code: string) => ApiError.fromHttpResponse(status, { code, message: code });

describe("shop action reasons", () => {
  const CODES = [
    "SELLER_UNAVAILABLE", "CANNOT_BUY_OWN_PRODUCT", "CANNOT_REVIEW_OWN_SHOP", "ADDRESS_MANAGED_BY_SHOP",
    "NOT_A_MEMBER", "HOME_COMMUNITY_MEMBERSHIP_REQUIRED", "PREMIUM_REQUIRED", "SELLER_PERMISSION_REQUIRED",
    "COMMUNITY_MODULE_NOT_AVAILABLE", "PRODUCT_UNAVAILABLE",
  ];

  it.each(CODES)("describes %s in plain words, never the raw code", (code) => {
    const message = shopReasonMessage(code);
    expect(message).toBeTruthy();
    expect(message).not.toContain(code);
    expect(message).toMatch(/[a-z]/);
    // Forbidden (403) and conflict (409) responses both resolve through the same mapping.
    expect(shopActionErrorMessage(apiError(409, code), "fallback")).toBe(message);
    expect(shopActionErrorMessage(apiError(403, code), "fallback")).toBe(message);
  });

  it("uses the API client's safe message for unknown codes and the fallback for non-API errors", () => {
    const unknown = apiError(409, "SOMETHING_NEW");
    expect(shopActionErrorMessage(unknown, "fallback")).toBe(unknown.userMessage);
    expect(shopActionErrorMessage(new Error("boom"), "fallback")).toBe("fallback");
  });

  it("recognises the community module gate only", () => {
    expect(isShopModuleUnavailable(apiError(403, "COMMUNITY_MODULE_NOT_AVAILABLE"))).toBe(true);
    expect(isShopModuleUnavailable(apiError(403, "SELLER_PERMISSION_REQUIRED"))).toBe(false);
    expect(isShopModuleUnavailable(new Error("x"))).toBe(false);
  });

  it("covers the new codes in checkout too, and prefers the item wording for line issues", () => {
    expect(checkoutErrorMessage("CANNOT_BUY_OWN_PRODUCT", "fallback")).toBe("You can't buy from your own shop.");
    expect(checkoutErrorMessage("SELLER_UNAVAILABLE", "fallback")).toBe("This seller isn't taking orders right now.");
    expect(checkoutIssueMessage("SELLER_UNAVAILABLE:Tsion Crafts")).toBe("Tsion Crafts isn't taking orders right now.");
    expect(checkoutErrorMessage("COMMUNITY_MODULE_NOT_AVAILABLE", "fallback")).toMatch(/isn't available in this community/);
    expect(checkoutIssueMessage("PRODUCT_UNAVAILABLE:Jacket")).toBe("“Jacket” is no longer available.");
    expect(shopReasonMessage("PRODUCT_UNAVAILABLE")).toBe("This item is no longer available.");
  });

  it("describes every order-lifecycle and shipping-method code without showing it raw", () => {
    const codes = [
      "SELLER_ORDER_NOT_FOUND", "SELLER_ORDER_NOT_CANCELLABLE", "NOTHING_TO_CANCEL", "LABEL_VOID_REQUIRED",
      "SHIPMENT_NOT_CANCELLABLE", "LABEL_PURCHASE_IN_PROGRESS", "SHIPPING_PROVIDER_UNAVAILABLE", "SHIPMENT_CANCELLED",
      "SELLER_ORDER_NOT_SHIPPABLE", "BASE_RATE_REQUIRED", "METHOD_CURRENCY_REQUIRED",
    ];
    for (const code of codes) {
      const message = shopReasonMessage(code);
      expect(message).toBeTruthy();
      expect(message).not.toContain(code);
      expect(shopActionErrorMessage(apiError(409, code), "fallback")).toBe(message);
    }
    expect(shopReasonMessage("BASE_RATE_REQUIRED")).toMatch(/Enter 0 if delivery is free/);
    expect(shopReasonMessage("LABEL_VOID_REQUIRED")).toMatch(/Void the label first/);
    // A seller action has no shop name to put in the checkout wording.
    expect(shopReasonMessage("SHIPPING_PROVIDER_UNAVAILABLE")).toBe("The shipping provider is temporarily unavailable. Try again shortly.");
    expect(checkoutIssueMessage("SHIPPING_PROVIDER_UNAVAILABLE:Tsion Crafts")).toMatch(/Tsion Crafts/);
  });
});
