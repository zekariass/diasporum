import {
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
    expect(checkoutIssueMessage("OUT_OF_STOCK:Jacket")).toBe("OUT_OF_STOCK:Jacket");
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
