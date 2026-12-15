import { browseEmptyCopy } from "@/features/shop/utils/browse-empty";

const base = { query: "", communityOnly: false, filtered: false, countryName: "Ethiopia" };

describe("browseEmptyCopy", () => {
  it("names the country when the market simply has nothing for sale", () => {
    const copy = browseEmptyCopy(base);
    expect(copy.title).toBe("Nothing for sale in Ethiopia yet");
    expect(copy.icon).toBe("storefront-outline");
    expect(copy.message).toContain("change the country above");
    expect(copy.message).not.toMatch(/search/i);
  });

  it("keeps the search wording when a search found nothing", () => {
    expect(browseEmptyCopy({ ...base, query: "  krar " })).toEqual({
      icon: "search",
      title: "No results",
      message: 'Nothing found for "krar".',
    });
  });

  it("suggests removing a filter when a category or condition filter is on", () => {
    expect(browseEmptyCopy({ ...base, filtered: true }).message)
      .toBe("Nothing matches these filters in Ethiopia. Try removing a filter.");
  });

  it("explains the community filter before anything else", () => {
    expect(browseEmptyCopy({ ...base, communityOnly: true, query: "krar", filtered: true }).message)
      .toMatch(/Turn off “My community”/);
  });

  it("has neutral wording when no market is selected", () => {
    expect(browseEmptyCopy({ ...base, countryName: null }).title).toBe("Nothing for sale yet");
  });
});
