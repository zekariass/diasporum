import {
  buildCommunityChoices,
  communityFilterParam,
  pickCommunity,
} from "@/features/shop/utils/browse-community";

const ALL = "__all__";
const ref = (id: string, name: string, origin: string, destination: string) =>
  ({ id, name, originCountryId: origin, destinationCountryId: destination });

// The buyer is Ethiopian, living in the UK, and has also joined an Eritrean community there.
const joined = [
  ref("uk-erit", "Eritreans in UK", "er", "gb"),
  ref("uk-eth", "Ethiopians in UK", "et", "gb"),
  ref("us-eth", "Ethiopians in US", "et", "us"),
];
const catalogueCa = [
  ref("ca-chn", "Chinese in Canada", "cn", "ca"),
  ref("ca-eth", "Ethiopians in Canada", "et", "ca"),
  ref("ca-phl", "Filipinos in Canada", "ph", "ca"),
];

describe("buildCommunityChoices", () => {
  it("offers only the communities living in the chosen country, the home community first", () => {
    expect(buildCommunityChoices({ countryId: "gb", joined, catalogue: [], homeId: "uk-eth" })).toEqual([
      { id: "uk-eth", name: "Ethiopians in UK", home: true, joined: true },
      { id: "uk-erit", name: "Eritreans in UK", home: false, joined: true },
    ]);
    expect(buildCommunityChoices({ countryId: "us", joined, catalogue: [], homeId: "uk-eth" })
      .map((c) => c.id)).toEqual(["us-eth"]);
  });

  it("follows the country: a country with none of the buyer's communities lists its catalogue", () => {
    const choices = buildCommunityChoices({ countryId: "ca", joined, catalogue: catalogueCa, homeId: "uk-eth" });
    expect(choices.map((c) => c.id)).toEqual(["ca-eth", "ca-chn", "ca-phl"]);
    expect(choices.every((c) => !c.joined && !c.home)).toBe(true);
  });

  it("puts the communities that share the home community's origin ahead of the rest", () => {
    const withHome = buildCommunityChoices({ countryId: "ca", joined, catalogue: [...catalogueCa].reverse(), homeId: "uk-eth" });
    expect(withHome[0].id).toBe("ca-eth");
    const noHome = buildCommunityChoices({ countryId: "ca", joined, catalogue: [...catalogueCa].reverse(), homeId: null });
    expect(noHome.map((c) => c.id)).toEqual(["ca-phl", "ca-eth", "ca-chn"]);
  });

  it("lists joined communities before the catalogue and never repeats one", () => {
    const catalogueGb = [ref("uk-eth", "Ethiopians in UK", "et", "gb"), ref("uk-chn", "Chinese in UK", "cn", "gb")];
    const choices = buildCommunityChoices({ countryId: "gb", joined, catalogue: [...catalogueGb, ...catalogueGb], homeId: "uk-eth" });
    expect(choices.map((c) => [c.id, c.joined])).toEqual([
      ["uk-eth", true], ["uk-erit", true], ["uk-chn", false],
    ]);
  });

  it("offers nothing before the country is known", () => {
    expect(buildCommunityChoices({ countryId: null, joined, catalogue: catalogueCa, homeId: "uk-eth" })).toEqual([]);
  });
});

describe("pickCommunity", () => {
  const gb = buildCommunityChoices({ countryId: "gb", joined, catalogue: [], homeId: "uk-eth" });
  const ca = buildCommunityChoices({ countryId: "ca", joined, catalogue: catalogueCa, homeId: "uk-eth" });

  it("defaults to the home community where the buyer has one", () => {
    expect(pickCommunity(gb, null, ALL, "uk-eth", "uk-erit")).toBe("uk-eth");
  });

  it("falls back to the browsed community, then another joined one, then all", () => {
    expect(pickCommunity(gb, null, ALL, null, "uk-erit")).toBe("uk-erit");
    expect(pickCommunity(gb, null, ALL, null, null)).toBe("uk-eth");
    expect(pickCommunity([], null, ALL, null, null)).toBeNull();
  });

  it("starts on all communities in a country where the buyer belongs to none", () => {
    expect(pickCommunity(ca, null, ALL, "uk-eth", "uk-eth")).toBeNull();
  });

  it("honours a saved community on offer and an explicit all, and drops a stale or foreign one", () => {
    expect(pickCommunity(gb, "uk-erit", ALL, "uk-eth", "uk-eth")).toBe("uk-erit");
    expect(pickCommunity(ca, "ca-chn", ALL, "uk-eth", "uk-eth")).toBe("ca-chn");
    expect(pickCommunity(gb, ALL, ALL, "uk-eth", "uk-eth")).toBeNull();
    expect(pickCommunity(gb, "ca-chn", ALL, "uk-eth", "uk-eth")).toBe("uk-eth");
    expect(pickCommunity(gb, "c-gone", ALL, "uk-eth", "uk-erit")).toBe("uk-eth");
  });
});

describe("communityFilterParam", () => {
  it("sends the selected community and nothing for all communities", () => {
    expect(communityFilterParam("uk-eth")).toBe("uk-eth");
    expect(communityFilterParam(null)).toBeUndefined();
  });
});
