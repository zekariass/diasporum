import {
  amountStepHint,
  amountStepMinor,
  amountStepProblem,
  currencyExponent,
  fromMinor,
  toMinor,
} from "@/features/shop/utils/money-input";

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

describe("amount steps for three-decimal currencies", () => {
  it("only BHD, JOD, KWD, OMR and TND move in steps of 10 minor units", () => {
    for (const code of ["BHD", "JOD", "KWD", "OMR", "TND", "kwd"]) expect(amountStepMinor(code)).toBe(10);
    for (const code of ["GBP", "EUR", "JPY", "ETB", null, undefined]) expect(amountStepMinor(code)).toBe(1);
  });

  it("MGA is two-decimal in ISO but the provider takes whole ariary, so it moves in steps of 100 minor units", () => {
    expect(currencyExponent("MGA")).toBe(2);
    expect(amountStepMinor("MGA")).toBe(100);
    expect(amountStepHint("MGA")).toBe("Use whole amounts, without decimals");
    expect(amountStepProblem("5000.50", "MGA")).toBe("Use whole amounts, without decimals.");
    expect(amountStepProblem("5000", "MGA")).toBeNull();
  });

  it("hints at the step for those currencies and says nothing for the rest", () => {
    expect(amountStepHint("KWD")).toBe("Use amounts in steps of 0.010");
    expect(amountStepHint("GBP")).toBeNull();
    expect(amountStepHint(null)).toBeNull();
  });

  it("flags only amounts that are not a multiple of the step", () => {
    expect(amountStepProblem("5.005", "KWD")).toBe("Use amounts in steps of 0.010.");
    expect(amountStepProblem("5.001", "OMR")).toBe("Use amounts in steps of 0.010.");
    expect(amountStepProblem("5.010", "KWD")).toBeNull();
    expect(amountStepProblem("5.01", "KWD")).toBeNull();
    expect(amountStepProblem("5", "BHD")).toBeNull();
    // Blank or unparseable input is somebody else's error; two-decimal currencies have no step.
    expect(amountStepProblem("", "KWD")).toBeNull();
    expect(amountStepProblem("abc", "KWD")).toBeNull();
    expect(amountStepProblem("5.005", "GBP")).toBeNull();
  });
});
