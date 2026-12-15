import { countryInSentence, countryTakesArticle } from "@/features/shop/utils/country-grammar";

describe("countryInSentence", () => {
  it.each([
    ["United States", "US"], ["United Kingdom", "GB"], ["Netherlands", "NL"], ["Philippines", "PH"],
    ["United Arab Emirates", "AE"], ["Czech Republic", "CZ"], ["Dominican Republic", "DO"],
    ["Central African Republic", "CF"], ["Gambia", "GM"], ["Bahamas", "BS"], ["Comoros", "KM"],
    ["Maldives", "MV"], ["Marshall Islands", "MH"], ["Solomon Islands", "SB"],
    ["Democratic Republic of the Congo", "CD"], ["Republic of the Congo", "CG"],
  ])("puts 'the' before %s", (name, iso2) => {
    expect(countryInSentence(name, iso2)).toBe(`the ${name}`);
    expect(countryTakesArticle(name, iso2)).toBe(true);
  });

  it("keys on ISO2 even when the display name differs", () => {
    expect(countryInSentence("DR Congo", "CD")).toBe("the DR Congo");
    expect(countryInSentence("The Gambia", "GM")).toBe("the Gambia");
    expect(countryInSentence("USA", "US")).toBe("the USA");
  });

  it("falls back to the name when there is no ISO2", () => {
    expect(countryInSentence("United States")).toBe("the United States");
    expect(countryInSentence("united kingdom", null)).toBe("the united kingdom");
    expect(countryInSentence("Kenya")).toBe("Kenya");
  });

  it("leaves other countries bare", () => {
    for (const [name, iso2] of [["Kenya", "KE"], ["Ethiopia", "ET"], ["Germany", "DE"], ["Czechia", "CZ"], ["Niger", "NE"]]) {
      expect(countryInSentence(name, iso2)).toBe(name);
    }
  });

  it("can start a sentence and tolerates empty input", () => {
    expect(countryInSentence("United States", "US", { capitalize: true })).toBe("The United States");
    expect(countryInSentence("Kenya", "KE", { capitalize: true })).toBe("Kenya");
    expect(countryInSentence(null, null)).toBe("");
    expect(countryInSentence("  ", "US")).toBe("");
  });
});
