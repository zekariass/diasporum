import {
  buildDiscountInput,
  defaultDiscountWindow,
  discountSummary,
  discountWindow,
  emptyDiscountDraft,
  type DiscountDraft,
} from "@/features/shop/utils/discount-form";

const NOW = new Date(2026, 5, 10, 9, 30, 0);

const draft = (over: Partial<DiscountDraft>): DiscountDraft => ({
  ...emptyDiscountDraft("GBP", NOW), code: "save10", value: "10", ...over,
});

describe("discount form", () => {
  it("defaults to a window that starts today and ends in 30 days", () => {
    expect(defaultDiscountWindow(NOW)).toEqual({ startsOn: "2026-06-10", endsOn: "2026-07-10" });
  });

  it("builds a PERCENTAGE code with a valid window", () => {
    const built = buildDiscountInput(draft({ usageLimit: "50" }), NOW);
    expect(built).toEqual({
      input: {
        code: "SAVE10",
        discountType: "PERCENTAGE",
        discountValue: 10,
        currencyCode: "GBP",
        minimumOrderAmountMinor: null,
        totalUsageLimit: 50,
        startsAt: NOW.toISOString(),
        endsAt: new Date(2026, 6, 10, 23, 59, 59, 999).toISOString(),
      },
    });
  });

  it("sends FIXED_AMOUNT in the currency's minor units, with the currency", () => {
    const gbp = buildDiscountInput(draft({ kind: "FIXED_AMOUNT", value: "5.50", minOrder: "20" }), NOW);
    expect(gbp).toMatchObject({ input: { discountType: "FIXED_AMOUNT", discountValue: 550, currencyCode: "GBP", minimumOrderAmountMinor: 2000 } });

    const jpy = buildDiscountInput(draft({ kind: "FIXED_AMOUNT", value: "500", minOrder: "3000", currency: "JPY" }), NOW);
    expect(jpy).toMatchObject({ input: { discountValue: 500, currencyCode: "JPY", minimumOrderAmountMinor: 3000 } });

    const kwd = buildDiscountInput(draft({ kind: "FIXED_AMOUNT", value: "1.5", minOrder: "10", currency: "kwd" }), NOW);
    expect(kwd).toMatchObject({ input: { discountValue: 1500, currencyCode: "KWD", minimumOrderAmountMinor: 10000 } });
  });

  it("sends no value for FREE_SHIPPING", () => {
    const built = buildDiscountInput(draft({ kind: "FREE_SHIPPING", value: "99" }), NOW);
    expect(built).toMatchObject({ input: { discountType: "FREE_SHIPPING", discountValue: null } });
  });

  it("requires a currency for a fixed amount", () => {
    expect(buildDiscountInput(draft({ kind: "FIXED_AMOUNT", value: "5", currency: "" }), NOW))
      .toEqual({ error: "Choose the currency this amount is in." });
  });

  it("rejects bad codes, values, limits and windows before calling the server", () => {
    expect(buildDiscountInput(draft({ code: "a" }), NOW)).toHaveProperty("error");
    expect(buildDiscountInput(draft({ code: "SAVE 10" }), NOW)).toHaveProperty("error");
    expect(buildDiscountInput(draft({ value: "" }), NOW)).toHaveProperty("error");
    expect(buildDiscountInput(draft({ value: "101" }), NOW)).toHaveProperty("error");
    expect(buildDiscountInput(draft({ kind: "FIXED_AMOUNT", value: "0" }), NOW)).toHaveProperty("error");
    expect(buildDiscountInput(draft({ usageLimit: "0" }), NOW)).toHaveProperty("error");
    expect(buildDiscountInput(draft({ minOrder: "abc" }), NOW)).toHaveProperty("error");
    expect(buildDiscountInput(draft({ endsOn: "2026-06-01" }), NOW)).toEqual({ error: "The end date has already passed." });
    expect(buildDiscountInput(draft({ startsOn: "2026-06-20", endsOn: "2026-06-15" }), NOW))
      .toEqual({ error: "The end date must be after the start date." });
  });

  it("starts a future-dated code at local midnight and ends it at the end of the last day", () => {
    const window = discountWindow("2026-06-20", "2026-06-20", NOW);
    expect(window).toEqual({
      startsAt: new Date(2026, 5, 20).toISOString(),
      endsAt: new Date(2026, 5, 20, 23, 59, 59, 999).toISOString(),
    });
    expect(discountWindow("", "2026-06-20", NOW)).toHaveProperty("error");
  });

  it("summarises codes using their own currency exponent", () => {
    const fmt = (minor: number, code: string | null) => `${minor / 10 ** (code === "JPY" ? 0 : 2)} ${code}`;
    expect(discountSummary({ discountType: "PERCENTAGE", discountValue: 10, currencyCode: null }, fmt)).toBe("10% off");
    expect(discountSummary({ discountType: "FREE_SHIPPING", discountValue: null, currencyCode: null }, fmt)).toBe("Free shipping");
    expect(discountSummary({ discountType: "FIXED_AMOUNT", discountValue: 500, currencyCode: "JPY" }, fmt)).toBe("500 JPY off");
  });
});

describe("fixed discounts in three-decimal currencies", () => {
  it("accepts steps of 0.010 and explains anything finer", () => {
    expect(buildDiscountInput(draft({ kind: "FIXED_AMOUNT", value: "1.510", currency: "KWD" }), NOW))
      .toMatchObject({ input: { discountValue: 1510, currencyCode: "KWD" } });
    expect(buildDiscountInput(draft({ kind: "FIXED_AMOUNT", value: "1.505", currency: "KWD" }), NOW))
      .toEqual({ error: "Use amounts in steps of 0.010." });
    // Two-decimal currencies and percentages have no such step.
    expect(buildDiscountInput(draft({ kind: "FIXED_AMOUNT", value: "1.55", currency: "GBP" }), NOW))
      .toMatchObject({ input: { discountValue: 155 } });
    expect(buildDiscountInput(draft({ kind: "PERCENTAGE", value: "12.5", currency: "KWD" }), NOW))
      .toMatchObject({ input: { discountValue: 12.5 } });
  });
});
