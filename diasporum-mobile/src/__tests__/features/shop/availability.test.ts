import {
  isSellerNotPayable,
  shopOrdersNotice,
  unavailableLabel,
  unavailableMessage,
} from "@/features/shop/utils/availability";

describe("availability", () => {
  it("says a shop whose seller can't be paid yet can't take orders", () => {
    expect(unavailableMessage("SELLER_NOT_PAYABLE", "Kenya")).toBe("This shop can't take orders yet.");
    expect(unavailableLabel("SELLER_NOT_PAYABLE")).toBe("Unavailable");
    expect(unavailableLabel("OUT_OF_STOCK")).toBe("Sold out");
  });

  it("keeps the existing wording for the other reasons", () => {
    expect(unavailableMessage("NOT_AVAILABLE_IN_MARKET", "Kenya")).toBe("This item isn't sold in Kenya.");
    expect(unavailableMessage("SOMETHING_NEW")).toBe("This item can't be bought right now.");
  });

  it("recognises the reason", () => {
    expect(isSellerNotPayable("SELLER_NOT_PAYABLE")).toBe(true);
    expect(isSellerNotPayable("OUT_OF_STOCK")).toBe(false);
    expect(isSellerNotPayable(null)).toBe(false);
  });

  it("gives a shop page notice only for a shop that is visible but can't sell", () => {
    expect(shopOrdersNotice({ purchasable: false, unavailableReason: "SELLER_NOT_PAYABLE" }))
      .toBe("This shop can't take orders yet.");
    expect(shopOrdersNotice({ purchasable: true, unavailableReason: null })).toBeNull();
    // Older backends send neither field.
    expect(shopOrdersNotice({})).toBeNull();
    // A reason we don't describe is not guessed at.
    expect(shopOrdersNotice({ purchasable: false, unavailableReason: "OTHER" })).toBeNull();
  });
});
