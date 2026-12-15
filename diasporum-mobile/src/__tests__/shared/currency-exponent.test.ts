import { currencyExponent } from "@/shared/utils/currency-exponent";
import { currencyExponent as shopExponent, toMinor as shopToMinor } from "@/features/shop/utils/money-input";
import { currencyExponent as adExponent, formatMinor, fromMinor, toMinor } from "@/features/ads/utils/ad-money";

describe("currencyExponent (ISO 4217 minor units, as the backend counts them)", () => {
  it("uses the ISO exponent, not Intl/CLDR, for the Malagasy ariary", () => {
    // CLDR (Intl) rounds MGA to whole units; ISO 4217, the backend's currencies table and
    // java.util.Currency all say 2. Stripe is zero-decimal and the backend converts.
    expect(currencyExponent("MGA")).toBe(2);
    expect(currencyExponent(" mga ")).toBe(2);
  });

  it("does not follow CLDR for other currencies it rounds to whole units", () => {
    for (const code of ["IQD", "LYD"]) expect(currencyExponent(code)).toBe(3);
    for (const code of ["ALL", "LAK", "IDR", "IRR", "AFN", "LBP", "MMK", "SOS", "SYP", "YER"]) {
      expect(currencyExponent(code)).toBe(2);
    }
  });

  it("keeps the zero-, three- and four-decimal currencies", () => {
    for (const code of ["JPY", "KRW", "UGX", "RWF", "XOF", "XAF", "VND", "ISK", "CLP"]) expect(currencyExponent(code)).toBe(0);
    for (const code of ["KWD", "BHD", "OMR", "JOD", "TND"]) expect(currencyExponent(code)).toBe(3);
    expect(currencyExponent("CLF")).toBe(4);
    for (const code of ["GBP", "USD", "EUR", "ETB", "KES", "NGN"]) expect(currencyExponent(code)).toBe(2);
  });

  it("falls back to 2 for blank or unknown codes", () => {
    expect(currencyExponent(null)).toBe(2);
    expect(currencyExponent(undefined)).toBe(2);
    expect(currencyExponent("")).toBe(2);
    expect(currencyExponent("not-a-currency")).toBe(2);
  });

  it("is the one exponent shop and ads amounts use", () => {
    expect(shopExponent("MGA")).toBe(2);
    expect(adExponent("MGA")).toBe(2);
    // 5,000 ariary is 500000 minor units, the same number the backend stores.
    expect(shopToMinor("5000", shopExponent("MGA"))).toBe(500000);
    expect(toMinor("5000", "MGA")).toBe(500000);
    expect(toMinor("5000.50", "MGA")).toBe(500050);
    expect(fromMinor(500000, "MGA")).toBe("5000.00");
    expect(formatMinor(500000, "MGA")).toMatch(/5.?000\.00/);
  });
});
