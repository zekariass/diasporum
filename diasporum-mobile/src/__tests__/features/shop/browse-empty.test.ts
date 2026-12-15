import { browseEmptyCopy } from "@/features/shop/utils/browse-empty";

const base = { query: "", communityName: null, filtered: false, countryName: "Ethiopia", countryIso2: "ET" };

describe("browseEmptyCopy", () => {
  it("names the country when the market simply has nothing for sale", () => {
    const copy = browseEmptyCopy(base);
    expect(copy.title).toBe("Nothing for sale in Ethiopia yet");
    expect(copy.icon).toBe("storefront-outline");
    expect(copy.message).toContain("change the country above");
    expect(copy.message).not.toMatch(/search/i);
    expect(copy.showAllCommunities).toBeUndefined();
  });

  it("puts 'the' before the countries that need it", () => {
    expect(browseEmptyCopy({ ...base, countryName: "United Kingdom", countryIso2: "GB" }).title)
      .toBe("Nothing for sale in the United Kingdom yet");
    expect(browseEmptyCopy({ ...base, countryName: "United States", countryIso2: "US", filtered: true }).message)
      .toBe("Nothing matches these filters in the United States. Try removing a filter.");
  });

  it("keeps the search wording when a search found nothing", () => {
    expect(browseEmptyCopy({ ...base, query: "  krar " })).toEqual({
      icon: "search",
      title: "No results",
      message: 'Nothing found for "krar".',
    });
  });

  it("suggests removing a filter when a category, condition or sort is applied", () => {
    expect(browseEmptyCopy({ ...base, filtered: true }).message)
      .toBe("Nothing matches these filters in Ethiopia. Try removing a filter.");
  });

  it("explains a community that has nothing yet and offers all communities", () => {
    const copy = browseEmptyCopy({ ...base, communityName: "Ethiopians in US", countryName: "United States", countryIso2: "US" });
    expect(copy.title).toBe("Nothing here yet");
    expect(copy.message).toBe(
      "No shops linked to Ethiopians in US have items for sale in the United States yet. Try all communities to see everything on sale.");
    expect(copy.showAllCommunities).toBe(true);
  });

  it("offers all communities after a search or filter found nothing in a community", () => {
    const searched = browseEmptyCopy({ ...base, communityName: "Ethiopians in US", query: "krar" });
    expect(searched.message).toContain('"krar"');
    expect(searched.message).toContain("Ethiopians in US");
    expect(searched.showAllCommunities).toBe(true);
    const filtered = browseEmptyCopy({ ...base, communityName: "Ethiopians in US", filtered: true });
    expect(filtered.message).toContain("Remove a filter or try all communities");
    expect(filtered.showAllCommunities).toBe(true);
  });

  it("has neutral wording when no market is selected", () => {
    expect(browseEmptyCopy({ ...base, countryName: null, countryIso2: null }).title).toBe("Nothing for sale yet");
  });
});
