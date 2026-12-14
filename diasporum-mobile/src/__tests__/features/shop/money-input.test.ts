import { currencyExponent, fromMinor, toMinor } from "@/features/shop/utils/money-input";

describe("shop money input", () => {
  it("uses each currency's own minor-unit exponent", () => {
    expect(currencyExponent("GBP")).toBe(2);
    expect(currencyExponent("JPY")).toBe(0);
    expect(currencyExponent("KWD")).toBe(3);
    expect(currencyExponent("BHD")).toBe(3);
    expect(currencyExponent("OMR")).toBe(3);
    expect(currencyExponent(null)).toBe(2);
    expect(currencyExponent("not-a-currency")).toBe(2);
  });

  it("converts typed amounts without assuming two decimals", () => {
    expect(toMinor("500", currencyExponent("JPY"))).toBe(500);
    expect(toMinor("1.234", currencyExponent("KWD"))).toBe(1234);
    expect(toMinor("12,50", currencyExponent("GBP"))).toBe(1250);
    expect(toMinor(" 5. ", 2)).toBe(500);
    expect(toMinor(".5", 2)).toBe(50);
  });

  it("rounds half-up without floating-point drift", () => {
    expect(toMinor("1.005", 2)).toBe(101);
    expect(toMinor("0.285", 2)).toBe(29);
    expect(toMinor("19.99", 2)).toBe(1999);
    expect(toMinor("8.325", 2)).toBe(833);
  });

  it("rejects blank and malformed input", () => {
    expect(toMinor("", 2)).toBeNaN();
    expect(toMinor("abc", 2)).toBeNaN();
    expect(toMinor("1e5", 2)).toBeNaN();
    expect(toMinor("1.2.3", 2)).toBeNaN();
  });

  it("shows stored minor units back in the currency's exponent", () => {
    expect(fromMinor(500, 0)).toBe("500");
    expect(fromMinor(1234, 3)).toBe("1.234");
    expect(fromMinor(1250, 2)).toBe("12.50");
  });
});
