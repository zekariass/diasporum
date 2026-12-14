import {
  checkoutErrorMessage,
  checkoutIssueMessage,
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
