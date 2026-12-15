import { shippingMethodInput, type ShippingMethodForm } from "@/features/shop/utils/shipping-method";

const form = (patch: Partial<ShippingMethodForm>): ShippingMethodForm => ({
  name: "Own courier", methodType: "EXTERNAL_CARRIER", currency: "GBP", exponent: 2, baseRate: "",
  perKg: "", freeAbove: "", maxWeight: "", transitMin: "", transitMax: "", ...patch,
});
const ok = (patch: Partial<ShippingMethodForm>) => {
  const built = shippingMethodInput(form(patch));
  if ("error" in built) throw new Error(built.error);
  return built.input;
};
const err = (patch: Partial<ShippingMethodForm>) => {
  const built = shippingMethodInput(form(patch));
  return "error" in built ? built.error : null;
};

describe("shipping method input", () => {
  it("requires a base rate for an external carrier, with 0 meaning free", () => {
    expect(err({ baseRate: "" })).toBe("Set a price for this method. Enter 0 if delivery is free.");
    expect(err({ baseRate: "abc" })).toMatch(/Set a price/);
    expect(err({ baseRate: "-1" })).toMatch(/Set a price/);
    const free = ok({ baseRate: "0" });
    expect(free.rules?.baseRateMinor).toBe(0);
  });

  it("needs a currency once an external carrier has a price, but not when it is free", () => {
    expect(err({ baseRate: "4.50", currency: "" })).toMatch(/currency hasn't loaded/);
    const priced = ok({ baseRate: "4.50" });
    expect(priced).toMatchObject({ currencyCode: "GBP", rules: { baseRateMinor: 450 } });
    expect(ok({ baseRate: "0", currency: "" }).currencyCode).toBeNull();
    expect(ok({ baseRate: "0" }).currencyCode).toBe("GBP");
  });

  it("uses the currency's own exponent", () => {
    expect(ok({ baseRate: "500", currency: "JPY", exponent: 0 }).rules?.baseRateMinor).toBe(500);
  });

  it("keeps requiring a price and currency for the other priced methods", () => {
    expect(err({ methodType: "FLAT_RATE", baseRate: "" })).toBe("Set a base price in GBP.");
    expect(err({ methodType: "FLAT_RATE", baseRate: "0", currency: "" })).toMatch(/currency hasn't loaded/);
    expect(ok({ methodType: "FLAT_RATE", baseRate: "0" }).rules?.baseRateMinor).toBe(0);
    expect(err({ methodType: "WEIGHT_BASED", baseRate: "2", perKg: "" })).toBe("Set a per-kg rate in GBP.");
    expect(err({ methodType: "FREE_ABOVE_THRESHOLD", baseRate: "2", freeAbove: "" }))
      .toBe("Set the free-shipping threshold in GBP.");
  });

  it("needs no price for free and live-rate methods and always a name", () => {
    expect(ok({ methodType: "FREE" })).toMatchObject({ methodType: "FREE", currencyCode: null });
    expect(ok({ methodType: "SHIPPO_CALCULATED", currency: "" }).currencyCode).toBeNull();
    expect(err({ name: "  " })).toBe("Name the shipping method.");
  });

  it("passes the optional weight and transit rules through", () => {
    expect(ok({ baseRate: "0", maxWeight: "2000", transitMin: "2", transitMax: "5" }).rules)
      .toMatchObject({ maxWeightGrams: 2000, transitMinDays: 2, transitMaxDays: 5 });
  });
});
