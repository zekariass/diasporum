import { ApiError } from "@/core/api/api-error";
import {
  buildShopCommunitiesPayload,
  buildShopCommunityOptions,
  communitySearchFilter,
  initialShopCommunitySelection,
  MAX_SHOP_COMMUNITIES,
  sameShopCommunitySelection,
  setShopHomeCommunity,
  shopCommunityErrorMessage,
  toggleShopCommunity,
  validateShopCommunities,
} from "@/features/shop/utils/shop-communities";
import type { CommunityAccessContext, MembershipView } from "@/features/communities/types/community-types";
import type { ShopCommunityView } from "@/features/shop/types/shop-types";

function membership(communityId: string, status: MembershipView["status"] = "ACTIVE"): MembershipView {
  return { communityId, userId: "u", role: "MEMBER", status, joinedAt: "2026-01-01T00:00:00Z" };
}
function context(communityId: string, communityName: string): CommunityAccessContext {
  return { communityId, communityName, accessType: "DEFAULT", originCountryId: "et",
    destinationCountryId: "gb", modules: {} };
}
function shopCommunity(communityId: string, home = false): ShopCommunityView {
  return { communityId, name: `Name ${communityId}`, slug: communityId, home };
}

describe("buildShopCommunityOptions", () => {
  it("lists active memberships with names, then targeted non-member communities", () => {
    const options = buildShopCommunityOptions(
      [membership("a"), membership("b", "LEFT"), membership("c"), membership("d")],
      [context("a", "Ethiopians in London")],
      [shopCommunity("c", true), shopCommunity("x")],
    );
    expect(options).toEqual([
      { communityId: "a", name: "Ethiopians in London", member: true },
      { communityId: "c", name: "Name c", member: true },
      { communityId: "x", name: "Name x", member: false },
    ]);
  });
});

describe("community selection", () => {
  it("starts from the shop's current communities and home", () => {
    expect(initialShopCommunitySelection([shopCommunity("h", true), shopCommunity("b")]))
      .toEqual({ selectedIds: ["h", "b"], homeId: "h" });
  });

  it("clears home when the home community is deselected", () => {
    const next = toggleShopCommunity({ selectedIds: ["h", "b"], homeId: "h" }, "h");
    expect(next).toEqual({ selectedIds: ["b"], homeId: null });
  });

  it("does not exceed the maximum", () => {
    const full = { selectedIds: Array.from({ length: MAX_SHOP_COMMUNITIES }, (_, i) => `c${i}`), homeId: null };
    expect(toggleShopCommunity(full, "extra")).toBe(full);
    expect(setShopHomeCommunity(full, "extra")).toBe(full);
  });

  it("selects a community when it is made home, and toggles home off", () => {
    const withHome = setShopHomeCommunity({ selectedIds: ["b"], homeId: null }, "h");
    expect(withHome).toEqual({ selectedIds: ["b", "h"], homeId: "h" });
    expect(setShopHomeCommunity(withHome, "h")).toEqual({ selectedIds: ["b", "h"], homeId: null });
  });

  it("compares selections ignoring order", () => {
    expect(sameShopCommunitySelection({ selectedIds: ["a", "b"], homeId: "a" },
      { selectedIds: ["b", "a"], homeId: "a" })).toBe(true);
    expect(sameShopCommunitySelection({ selectedIds: ["a"], homeId: null },
      { selectedIds: ["a"], homeId: "a" })).toBe(false);
  });
});

describe("buildShopCommunitiesPayload", () => {
  it("dedupes ids and keeps home only when selected", () => {
    expect(buildShopCommunitiesPayload({ selectedIds: ["a", "b", "a"], homeId: "b" }))
      .toEqual({ communityIds: ["a", "b"], homeCommunityId: "b" });
    expect(buildShopCommunitiesPayload({ selectedIds: ["a"], homeId: "z" }))
      .toEqual({ communityIds: ["a"], homeCommunityId: null });
    expect(buildShopCommunitiesPayload({ selectedIds: [], homeId: null }))
      .toEqual({ communityIds: [], homeCommunityId: null });
  });

  it("pre-checks the backend rules", () => {
    const options = [
      { communityId: "a", name: "A", member: true },
      { communityId: "x", name: "X", member: false },
    ];
    expect(validateShopCommunities({ communityIds: ["a", "x"], homeCommunityId: "a" }, options)).toBeNull();
    expect(validateShopCommunities({ communityIds: ["x"], homeCommunityId: "x" }, options))
      .toBe("HOME_COMMUNITY_MEMBERSHIP_REQUIRED");
    const tooMany = Array.from({ length: MAX_SHOP_COMMUNITIES + 1 }, (_, i) => `c${i}`);
    expect(validateShopCommunities({ communityIds: tooMany, homeCommunityId: null }, options))
      .toBe("TOO_MANY_COMMUNITIES");
  });
});

describe("shopCommunityErrorMessage", () => {
  it.each(["TOO_MANY_COMMUNITIES", "COMMUNITY_NOT_AVAILABLE", "HOME_COMMUNITY_MEMBERSHIP_REQUIRED"])(
    "maps %s to friendly copy", (code) => {
      const message = shopCommunityErrorMessage(ApiError.fromHttpResponse(400, { code, message: code }));
      expect(message).not.toContain(code);
    });
});

describe("shopCommunityErrorMessage (backend reasons)", () => {
  it.each([
    ["HOME_COMMUNITY_MEMBERSHIP_REQUIRED", /home community/i],
    ["NOT_A_MEMBER", /active member/i],
    ["PREMIUM_REQUIRED", /Premium/],
    ["COMMUNITY_MODULE_NOT_AVAILABLE", /isn't available in this community/],
  ])("maps %s", (code, pattern) => {
    const message = shopCommunityErrorMessage(ApiError.fromHttpResponse(403, { code, message: code }));
    expect(message).toMatch(pattern);
    expect(message).not.toContain(code);
  });
});

describe("communitySearchFilter", () => {
  it("passes the active community only when the toggle is on", () => {
    expect(communitySearchFilter(true, "comm-1")).toBe("comm-1");
    expect(communitySearchFilter(false, "comm-1")).toBeUndefined();
    expect(communitySearchFilter(true, null)).toBeUndefined();
  });
});
