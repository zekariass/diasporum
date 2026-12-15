import {
  buildCommunityChoices,
  communityFilterParam,
  pickCommunity,
  UNNAMED_COMMUNITY,
} from "@/features/shop/utils/browse-community";

const ALL = "__all__";
const joined = [{ id: "c-a", name: "Eritreans in US" }, { id: "c-home", name: "Ethiopians in US" }];

describe("buildCommunityChoices", () => {
  it("puts the home community first and marks it", () => {
    expect(buildCommunityChoices(joined, "c-home", "c-a")).toEqual([
      { id: "c-home", name: "Ethiopians in US", home: true },
      { id: "c-a", name: "Eritreans in US", home: false },
    ]);
  });

  it("keeps session order when there is no home community", () => {
    expect(buildCommunityChoices(joined, null, null).map((c) => c.id)).toEqual(["c-a", "c-home"]);
  });

  it("keeps an id the session has no name for, so a default never disappears", () => {
    expect(buildCommunityChoices([], "c-home", "c-active")).toEqual([
      { id: "c-home", name: UNNAMED_COMMUNITY, home: true },
      { id: "c-active", name: UNNAMED_COMMUNITY, home: false },
    ]);
  });

  it("does not repeat a community", () => {
    expect(buildCommunityChoices([...joined, joined[0]], "c-home", "c-home")).toHaveLength(2);
  });
});

describe("pickCommunity", () => {
  const choices = buildCommunityChoices(joined, "c-home", "c-a");

  it("defaults to the home community", () => {
    expect(pickCommunity(choices, null, ALL, "c-home", "c-a")).toBe("c-home");
  });

  it("falls back to the active community, then to all", () => {
    expect(pickCommunity(choices, null, ALL, null, "c-a")).toBe("c-a");
    expect(pickCommunity(choices, null, ALL, "c-x", "c-y")).toBeNull();
    expect(pickCommunity([], null, ALL, null, null)).toBeNull();
  });

  it("honours a saved community that is still joined, an explicit all, and drops a stale one", () => {
    expect(pickCommunity(choices, "c-a", ALL, "c-home", "c-home")).toBe("c-a");
    expect(pickCommunity(choices, ALL, ALL, "c-home", "c-home")).toBeNull();
    expect(pickCommunity(choices, "c-gone", ALL, "c-home", "c-a")).toBe("c-home");
  });
});

describe("communityFilterParam", () => {
  it("sends the selected community and nothing for all communities", () => {
    expect(communityFilterParam("c-home")).toBe("c-home");
    expect(communityFilterParam(null)).toBeUndefined();
  });
});
