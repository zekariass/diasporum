import { newVariant, variantDraftFrom, variantInputFrom } from "@/features/shop/utils/product-drafts";
import type { SellerVariant } from "@/features/shop/types/shop-types";

const market = { countryId: "gb", currencyCode: "GBP", exponent: 2 };
const existing: SellerVariant = {
  id: "v-1", label: "Red / M", sku: "SKU1", barcode: null, weightGrams: 300, lengthMm: null,
  widthMm: null, heightMm: null, status: "ACTIVE",
  attributes: [{ definitionId: "d-color", attributeKey: "color", label: "Color", optionId: "o-red", value: null }],
  prices: [
    { marketCountryId: "gb", amount: { amountMinor: 1999, currencyCode: "GBP", exponent: 2 }, compareAt: null },
    { marketCountryId: "de", amount: { amountMinor: 2299, currencyCode: "EUR", exponent: 2 },
      compareAt: { amountMinor: 2999, currencyCode: "EUR", exponent: 2 } },
  ],
  onHand: 7, available: 5,
};

describe("product editor variant mapping", () => {
  it("prefills an existing variant and sends its id without initial stock", () => {
    const draft = variantDraftFrom(existing, "gb");
    expect(draft.price).toBe("19.99");
    expect(draft.attrs).toEqual({ "d-color": "o-red" });
    const input = variantInputFrom({ ...draft, price: "21.50" }, [], market);
    expect(input.id).toBe("v-1");
    expect(input).not.toHaveProperty("initialStock");
    expect(input.prices).toEqual([
      { marketCountryId: "gb", currencyCode: "GBP", amountMinor: 2150, compareAtAmountMinor: null },
      { marketCountryId: "de", currencyCode: "EUR", amountMinor: 2299, compareAtAmountMinor: 2999 },
    ]);
  });

  it("sends initial stock and no id for a new variant", () => {
    const input = variantInputFrom({ ...newVariant(), price: "5", stock: "4" }, [], market);
    expect(input).not.toHaveProperty("id");
    expect(input.initialStock).toBe(4);
    expect(input.prices[0].amountMinor).toBe(500);
  });
});
