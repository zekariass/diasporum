import {
  isLiveProduct,
  isLiveShop,
  isMaterialProductEdit,
  isMaterialShopTextEdit,
  isPendingReview,
  type ProductContentDraft,
} from "@/features/shop/utils/moderation";
import { canManagePricing, SHOP_ADMIN } from "@/features/shop/utils/seller-permissions";
import type { SellerProduct } from "@/features/shop/types/shop-types";

const product = {
  id: "p1", categoryId: "c1", name: "Kemis", description: "Cotton", brand: null, condition: "NEW",
  attributes: { colour: "white", size: "" }, tags: ["Dress", "Cotton"], status: "PUBLISHED",
  media: [
    { mediaId: "m2", url: null, role: "PRODUCT", displayOrder: 1, altText: null },
    { mediaId: "m1", url: null, role: "PRODUCT", displayOrder: 0, altText: null },
  ],
} as unknown as SellerProduct;

const same: ProductContentDraft = {
  name: " Kemis ", description: "Cotton", brand: "", condition: "NEW", categoryId: "c1",
  attributes: { colour: "white" }, tags: ["dress", "cotton"], mediaIds: ["m1", "m2"],
};

describe("material product edits", () => {
  it("ignores whitespace, blank-vs-null, empty attributes and tag case", () => {
    expect(isMaterialProductEdit(product, same)).toBe(false);
  });

  it.each([
    ["name", { name: "Kemis 2" }],
    ["description", { description: "Wool" }],
    ["brand", { brand: "Tsion" }],
    ["condition", { condition: "USED_GOOD" }],
    ["category", { categoryId: "c2" }],
    ["attributes", { attributes: { colour: "black" } }],
    ["tags", { tags: ["dress"] }],
    ["photo order", { mediaIds: ["m2", "m1"] }],
    ["photos", { mediaIds: ["m1", "m2", "m3"] }],
  ])("flags a changed %s", (_label, patch) => {
    expect(isMaterialProductEdit(product, { ...same, ...patch })).toBe(true);
  });
});

describe("material shop edits and statuses", () => {
  const shop = { name: "Tsion Crafts", description: null } as never;
  it("compares name and description only", () => {
    expect(isMaterialShopTextEdit(shop, "Tsion Crafts ", "")).toBe(false);
    expect(isMaterialShopTextEdit(shop, "Tsion Crafts", "Now with bags")).toBe(true);
    expect(isMaterialShopTextEdit(shop, "Tsion Studio", "")).toBe(true);
  });

  it("knows which statuses are live or pending", () => {
    expect(isLiveProduct("PUBLISHED")).toBe(true);
    expect(isLiveProduct("OUT_OF_STOCK")).toBe(true);
    expect(isLiveProduct("PAUSED")).toBe(false);
    expect(isLiveShop("ACTIVE")).toBe(true);
    expect(isLiveShop("PENDING_REVIEW")).toBe(false);
    expect(isPendingReview("PENDING_REVIEW")).toBe(true);
    expect(isPendingReview(undefined)).toBe(false);
  });
});

describe("seller permissions", () => {
  it("needs SHOP_ADMIN for prices and discounts, but stays open while capabilities are unknown", () => {
    expect(canManagePricing([SHOP_ADMIN, "CATALOG_EDIT"])).toBe(true);
    expect(canManagePricing(["CATALOG_EDIT"])).toBe(false);
    expect(canManagePricing(["CATALOG_EDIT", "LISTING_LIFECYCLE", "INVENTORY", "ORDERS"])).toBe(false);
    expect(canManagePricing(null)).toBe(true);
    expect(canManagePricing(undefined)).toBe(true);
  });
});
