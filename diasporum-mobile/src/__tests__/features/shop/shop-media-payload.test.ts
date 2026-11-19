import { buildShopMediaPayload } from "@/features/shop/utils/shop-media-payload";

const detail = {
  logoMediaId: "logo-1",
  coverMediaId: "cover-1",
  gallery: [
    { mediaId: "g2", url: null, role: "GALLERY", displayOrder: 1, altText: null },
    { mediaId: "g1", url: null, role: "GALLERY", displayOrder: 0, altText: null },
  ],
};

describe("buildShopMediaPayload", () => {
  it("keeps cover and gallery when only the logo changes", () => {
    expect(buildShopMediaPayload(detail, { logoMediaId: "logo-2" })).toEqual({
      logoMediaId: "logo-2", coverMediaId: "cover-1", galleryMediaIds: ["g1", "g2"],
    });
  });

  it("keeps logo and gallery when only the cover changes", () => {
    expect(buildShopMediaPayload(detail, { coverMediaId: "cover-2" })).toEqual({
      logoMediaId: "logo-1", coverMediaId: "cover-2", galleryMediaIds: ["g1", "g2"],
    });
  });

  it("keeps logo and cover when the gallery changes, de-duplicating ids", () => {
    expect(buildShopMediaPayload(detail, { galleryMediaIds: ["g1", "g3", "g3"] })).toEqual({
      logoMediaId: "logo-1", coverMediaId: "cover-1", galleryMediaIds: ["g1", "g3"],
    });
  });

  it("allows explicitly clearing a field with null", () => {
    expect(buildShopMediaPayload(detail, { coverMediaId: null }).coverMediaId).toBeNull();
  });

  it("sends nulls and an empty gallery for a shop without media", () => {
    expect(buildShopMediaPayload({ logoMediaId: null, coverMediaId: null, gallery: [] }, {}))
      .toEqual({ logoMediaId: null, coverMediaId: null, galleryMediaIds: [] });
  });
});
